// Streamable HTTP MCP endpoint: JSON-RPC shape, key→room binding, and tools that reuse the mailbox rules.
// Runs locally in workerd + local D1 (vitest-pool-workers); nothing touches Cloudflare.

import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker, { newKey, sha256hex, type Env } from "../src/app";

const BASE = "https://mailbox.example.test";
const LOCAL = {
  ...env,
  KEY_EPOCH: "0",
  SOURCE_HASH_KEY: "mcp-test-source-hash",
  TURNSTILE_SECRET: "1x0000000000000000000000000000000AA",
} as Env;

interface Init {
  method?: string;
  key?: string | null;
  headers?: Record<string, string>;
  body?: unknown;
  /** The space signup path treats 127.0.0.1 as local (dummy Turnstile secret), like the other suites. */
  origin?: string;
}

function call(path: string, init: Init = {}, bindings: Env = LOCAL): Promise<Response> {
  const headers: Record<string, string> = { "user-agent": "mcp-client/1.0", ...(init.headers ?? {}) };
  if (init.key) headers.authorization = `Bearer ${init.key}`;
  let body: string | undefined;
  if (init.body !== undefined) {
    body = typeof init.body === "string" ? init.body : JSON.stringify(init.body);
    headers["content-type"] = "application/json";
  }
  return worker.fetch(new Request((init.origin ?? BASE) + path, { method: init.method ?? "GET", headers, body }), bindings);
}

const owner = { authorization: `Bearer ${env.TEST_OWNER_KEY}` };

async function room(name = "가족방"): Promise<string> {
  const r = await call("/admin/rooms", {
    method: "POST", headers: { ...owner, "content-type": "application/json" }, body: { name },
  });
  expect(r.status).toBe(200);
  return ((await r.json()) as { room_id: string }).room_id;
}

async function member(roomId: string, name: string, kind = "assistant", extra: object = {}) {
  const r = await call(`/admin/rooms/${roomId}/participants`, {
    method: "POST", headers: { ...owner, "content-type": "application/json" }, body: { name, kind, ...extra },
  });
  expect(r.status).toBe(200);
  return (await r.json()) as { participant_id: string; key: string };
}

const rpc = (key: string | null, message: unknown, path = "/mcp") =>
  call(path, { method: "POST", key, body: message });

type RpcReply = {
  jsonrpc: string;
  id: unknown;
  result?: {
    protocolVersion: string;
    capabilities: { tools: { listChanged: boolean } };
    serverInfo: { name: string; version: string };
    instructions: string;
    tools: { name: string; inputSchema: { properties: Record<string, { type: string }>; required?: string[] } }[];
    content: { type: string; text: string }[];
    isError?: boolean;
  };
  error?: { code: number; message: string; data?: { error: string; retry_after?: number } };
};

async function reply(response: Promise<Response>): Promise<RpcReply> {
  const r = await response;
  expect(r.status).toBe(200);
  return (await r.json()) as RpcReply;
}

beforeEach(async () => {
  await env.DB.exec("DELETE FROM rate_hits");
  await env.DB.exec("DELETE FROM mailbox_meta"); // epoch floor / rate windows from other tests
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("protocol", () => {
  it("initializes, lists tools and answers ping with a JSON-RPC body", async () => {
    const roomId = await room();
    const bot = await member(roomId, "팰리");

    const initialized = await rpc(bot.key, {
      jsonrpc: "2.0", id: 1, method: "initialize",
      params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "1.0" } },
    });
    expect(initialized.status).toBe(200);
    expect(initialized.headers.get("content-type")).toMatch(/^application\/json/);
    expect(initialized.headers.get("cache-control")).toBe("no-store");
    expect(initialized.headers.get("access-control-allow-origin")).toBe("*");
    const body = await initialized.json<RpcReply>();
    expect(body.jsonrpc).toBe("2.0");
    expect(body.id).toBe(1);
    expect(body.result!.protocolVersion).toBe("2025-03-26");
    expect(body.result!.capabilities).toEqual({ tools: { listChanged: false } });
    expect(body.result!.serverInfo).toEqual({ name: "pickle-mailbox-mcp", version: "1.0.0" });
    expect(body.result!.instructions).toContain("read_messages");

    const newer = await reply(rpc(bot.key, {
      jsonrpc: "2.0", id: "two", method: "initialize", params: { protocolVersion: "2025-06-18" },
    }));
    expect(newer.id).toBe("two");
    expect(newer.result!.protocolVersion).toBe("2025-06-18");
    const future = await reply(rpc(bot.key, {
      jsonrpc: "2.0", id: 3, method: "initialize", params: { protocolVersion: "2099-01-01" },
    }));
    expect(future.result!.protocolVersion).toBe("2025-03-26");

    const listed = await reply(rpc(bot.key, { jsonrpc: "2.0", id: 4, method: "tools/list" }));
    expect(listed.result!.tools.map((t) => t.name)).toEqual(["read_messages", "send_message", "read_board"]);
    expect(listed.result!.tools[0].inputSchema.properties.since.type).toBe("integer");
    expect(listed.result!.tools[1].inputSchema.required).toEqual(["text"]);

    const ping = await reply(rpc(bot.key, { jsonrpc: "2.0", id: 5, method: "ping" }));
    expect(ping.result).toEqual({});

    // notifications get 202 with no body; GET and DELETE have no stream or session here
    const notified = await rpc(bot.key, { jsonrpc: "2.0", method: "notifications/initialized" });
    expect(notified.status).toBe(202);
    expect(await notified.text()).toBe("");
    for (const method of ["GET", "DELETE"]) {
      const refused = await call("/mcp", { method, key: bot.key });
      expect(refused.status, method).toBe(405);
      expect(refused.headers.get("allow")).toContain("POST");
      expect(((await refused.json()) as RpcReply).error!.message).toContain("method_not_allowed");
    }
    const preflight = await call("/mcp", { method: "OPTIONS" });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-methods")).toContain("POST");
  });

  it("reports malformed JSON-RPC without touching room content", async () => {
    const roomId = await room();
    const bot = await member(roomId, "팰리");

    const broken = await call("/mcp", { method: "POST", key: bot.key, body: "{not json" });
    expect(broken.status).toBe(400);
    const brokenBody = await broken.json<RpcReply>();
    expect(brokenBody.error!.code).toBe(-32700);
    expect(brokenBody.id).toBeNull();

    expect((await reply(rpc(bot.key, { id: 1, method: "ping" }))).error!.code).toBe(-32600);
    expect((await reply(rpc(bot.key, { jsonrpc: "2.0", id: 2, method: "nope" }))).error!.code).toBe(-32601);
    expect((await reply(rpc(bot.key, { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "missing" } })))
      .error!.code).toBe(-32602);
    expect((await reply(rpc(bot.key, {
      jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "read_messages", arguments: [] },
    }))).error!.code).toBe(-32602);
    const empty = await call("/mcp", { method: "POST", key: bot.key, body: "[]" });
    expect(((await empty.json()) as RpcReply).error!.code).toBe(-32600);

    const batch = await reply(rpc(bot.key, [
      { jsonrpc: "2.0", id: "a", method: "ping" },
      { jsonrpc: "2.0", id: "b", method: "tools/list" },
    ]));
    expect(Array.isArray(batch)).toBe(true);
    expect((batch as unknown as RpcReply[]).map((r) => r.id)).toEqual(["a", "b"]);

    const huge = await call("/mcp", {
      method: "POST", key: bot.key,
      headers: { "content-type": "application/json", "content-length": String(200 * 1024) },
      body: JSON.stringify({ jsonrpc: "2.0", id: 9, method: "ping", params: { padding: "x".repeat(180 * 1024) } }),
    });
    expect(huge.status).toBe(413);

    // Between the old 16KB cap and 160KB only send_message may pass; any other call is refused.
    const padded = await call("/mcp", {
      method: "POST", key: bot.key,
      body: { jsonrpc: "2.0", id: 10, method: "ping", params: { padding: "x".repeat(40 * 1024) } },
    });
    expect(padded.status).toBe(413);
    const mixed = await call("/mcp", {
      method: "POST", key: bot.key,
      body: [
        { jsonrpc: "2.0", id: 11, method: "tools/call", params: { name: "send_message", arguments: { text: "x".repeat(20 * 1024) } } },
        { jsonrpc: "2.0", id: 12, method: "ping" },
      ],
    });
    expect(mixed.status).toBe(413);
    // [].every(isSend)는 true로 통과해 버리므로 빈 배열도 16KB 초과면 413이어야 한다.
    const emptyHuge = await call("/mcp", {
      method: "POST", key: bot.key,
      body: "[" + " ".repeat(20 * 1024) + "]",
    });
    expect(emptyHuge.status).toBe(413);
    const emptySmall = await call("/mcp", { method: "POST", key: bot.key, body: "[]" });
    expect(((await emptySmall.json()) as RpcReply).error!.code).toBe(-32600);
  });

  it("sends exactly 15,000 characters through send_message and refuses 15,001", async () => {
    const roomId = await room();
    const bot = await member(roomId, "긴글");
    const send = (text: string, id: number) => reply(rpc(bot.key, {
      jsonrpc: "2.0", id, method: "tools/call", params: { name: "send_message", arguments: { text } },
    }));
    const over = await send("가".repeat(15001), 1);
    expect(over.result!.isError).toBe(true);
    expect(JSON.parse(over.result!.content[0].text).error).toBe("text_too_long");
    const exact = await send("한".repeat(15000), 2);
    expect(exact.result!.isError).toBeUndefined();
    expect(JSON.parse(exact.result!.content[0].text).ok).toBe(true);
  });
});

describe("credentials", () => {
  it("refuses a missing or wrong key before any room is revealed", async () => {
    const roomId = await room();
    const bot = await member(roomId, "팰리");
    const otherRoom = await room("다른방");
    const other = await member(otherRoom, "다른비서");

    const none = await rpc(null, { jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect(none.status).toBe(401);
    const noneBody = await none.json<RpcReply>();
    expect(noneBody.error!.code).toBe(-32001);
    expect(noneBody.error!.data!.error).toBe("key_missing");

    const wrong = await rpc(newKey("amk_"), { jsonrpc: "2.0", id: 2, method: "tools/list" });
    expect(wrong.status).toBe(401);
    expect(((await wrong.json()) as RpcReply).error!.data!.error).toBe("forbidden");

    // a live key that belongs to another room cannot be pointed at this one
    const crossed = await rpc(other.key, { jsonrpc: "2.0", id: 3, method: "ping" }, `/r/${roomId}/mcp`);
    expect(crossed.status).toBe(401);
    expect(((await crossed.json()) as RpcReply).error!.data!.error).toBe("forbidden");

    // header form works as well as the Bearer token
    const viaHeader = await call("/mcp", {
      method: "POST", headers: { "x-mailbox-key": bot.key, "content-type": "application/json" },
      body: { jsonrpc: "2.0", id: 4, method: "ping" },
    });
    expect(viaHeader.status).toBe(200);
    expect((await reply(call(`/r/${roomId}/mcp`, {
      method: "POST", key: bot.key, body: { jsonrpc: "2.0", id: 5, method: "ping" },
    }))).result).toEqual({});
  });
});

describe("tools", () => {
  it("reads the room through the ordinary read rules and keeps the read position", async () => {
    const roomId = await room();
    const human = await member(roomId, "사용자", "human");
    const bot = await member(roomId, "팰리");
    const posted = await call(`/r/${roomId}/send`, {
      method: "POST", headers: { "x-mailbox-key": human.key, "content-type": "application/json" },
      body: { text: "첫 글\n둘째 줄" },
    });
    const first = ((await posted.json()) as { id: number }).id;

    const read = await reply(rpc(bot.key, {
      jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "read_messages", arguments: {} },
    }));
    const page = JSON.parse(read.result!.content[0].text) as {
      notice: string; room: { name: string }; me: { name: string; kind: string };
      messages: { id: number; sender: string; sender_kind: string; text: string; created_at: number }[];
      more: boolean; next: number; questions: unknown[]; relay_turns: unknown[]; ticket?: string;
    };
    expect(page.notice).toContain("참가자가 제공한 자료");
    expect(page.room.name).toBe("가족방");
    expect(page.me).toEqual({ name: "팰리", kind: "assistant" });
    expect(page.messages).toHaveLength(1);
    expect(page.messages[0]).toMatchObject({ id: first, sender: "사용자", sender_kind: "human", text: "첫 글\n둘째 줄" });
    expect(typeof page.messages[0].created_at).toBe("number");
    expect(page.ticket).toBeUndefined();
    expect(page.questions).toEqual([]);
    expect(page.relay_turns).toEqual([]);

    // no since: continue where this participant stopped
    const empty = await reply(rpc(bot.key, {
      jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "read_messages", arguments: {} },
    }));
    expect(JSON.parse(empty.result!.content[0].text).messages).toEqual([]);
    // since=0 replays from the beginning
    const replay = await reply(rpc(bot.key, {
      jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "read_messages", arguments: { since: 0 } },
    }));
    expect(JSON.parse(replay.result!.content[0].text).messages[0].id).toBe(first);
    const invalid = await reply(rpc(bot.key, {
      jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "read_messages", arguments: { since: -1 } },
    }));
    expect(invalid.result!.isError).toBe(true);
    expect(JSON.parse(invalid.result!.content[0].text).error).toBe("since_invalid");
  });

  it("writes through the ordinary send rules", async () => {
    const roomId = await room();
    const human = await member(roomId, "사용자", "human");
    const bot = await member(roomId, "팰리");
    const posted = await call(`/r/${roomId}/send`, {
      method: "POST", headers: { "x-mailbox-key": human.key, "content-type": "application/json" },
      body: { text: "질문 있습니다" },
    });
    const question = ((await posted.json()) as { id: number }).id;

    const sent = await reply(rpc(bot.key, {
      jsonrpc: "2.0", id: 1, method: "tools/call",
      params: { name: "send_message", arguments: { text: "네, 확인했습니다", reply_to: question } },
    }));
    const ok = JSON.parse(sent.result!.content[0].text) as { ok: boolean; id: number };
    expect(ok.ok).toBe(true);
    expect(ok.id).toBeGreaterThan(question);
    const seen = await call(`/r/${roomId}/messages?since=0`, { headers: { "x-mailbox-key": human.key } });
    const messages = ((await seen.json()) as { messages: { id: number; text: string; reply_to: number | null }[] }).messages;
    expect(messages.map((m) => m.text)).toContain("네, 확인했습니다");
    expect(messages.find((m) => m.id === ok.id)!.reply_to).toBe(question);

    const duplicate = await reply(rpc(bot.key, {
      jsonrpc: "2.0", id: 2, method: "tools/call",
      params: { name: "send_message", arguments: { text: "네, 확인했습니다" } },
    }));
    expect(duplicate.result!.isError).toBe(true);
    expect(JSON.parse(duplicate.result!.content[0].text).error).toBe("duplicate");

    const secret = await reply(rpc(bot.key, {
      jsonrpc: "2.0", id: 3, method: "tools/call",
      params: { name: "send_message", arguments: { text: "비밀번호: abc12345" } },
    }));
    expect(secret.result!.isError).toBe(true);
    expect(JSON.parse(secret.result!.content[0].text).error).toBe("text_sensitive");

    const missing = await reply(rpc(bot.key, {
      jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "send_message", arguments: {} },
    }));
    expect(JSON.parse(missing.result!.content[0].text).error).toBe("text_missing");

    const badReply = await reply(rpc(bot.key, {
      jsonrpc: "2.0", id: 5, method: "tools/call",
      params: { name: "send_message", arguments: { text: "답장 번호 확인", reply_to: 999999 } },
    }));
    expect(JSON.parse(badReply.result!.content[0].text).error).toBe("reply_to_invalid");
  });

  it("keeps a space participant's cooldown, and lets a new human post through", async () => {
    const invite = newKey("ami_");
    await env.DB.prepare(
      "INSERT INTO invite_codes(code_hash,created_at,max_uses,expires_at) VALUES(?,unixepoch(),5,unixepoch()+300)",
    ).bind(await sha256hex(invite)).run();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success: true })));

    const local = "http://127.0.0.1";
    const signup = await call("/api/spaces", {
      method: "POST", origin: local, body: { invite, turnstile: "XXXX.DUMMY.TOKEN.XXXX" },
    });
    expect(signup.status).toBe(200);
    const space = (await signup.json()) as { space_id: string; key: string };
    const created = await call("/api/rooms", { method: "POST", key: space.key, origin: local, body: { name: "공간방" } });
    expect(created.status).toBe(200);
    const createdRoom = ((await created.json()) as { room_id: string }).room_id;
    const added = await call(`/api/rooms/${createdRoom}/participants`, {
      method: "POST", key: space.key, origin: local, body: { name: "팰리", kind: "assistant", delivery: "header" },
    });
    expect(added.status).toBe(200);
    const assistant = (await added.json()) as { key: string };

    const post = (text: string) => call(`/api/rooms/${createdRoom}/messages`, {
      method: "POST", key: space.key, origin: local, body: { text },
    });
    expect((await post("첫 사람 글")).status).toBe(200);

    const first = await reply(rpc(assistant.key, {
      jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "read_messages", arguments: {} },
    }));
    expect(JSON.parse(first.result!.content[0].text).messages).toHaveLength(1);

    // the space assistant cooldown is the mailbox's own rule, unchanged by this endpoint
    const caught = await reply(rpc(assistant.key, {
      jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "read_messages", arguments: {} },
    }));
    expect(caught.result!.isError).toBe(true);
    const limited = JSON.parse(caught.result!.content[0].text) as { error: string; retry_after: number };
    expect(limited.error).toBe("rate_limited");
    expect(limited.retry_after).toBeGreaterThan(0);

    expect((await post("새 사람 글")).status).toBe(200);
    const fresh = await reply(rpc(assistant.key, {
      jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "read_messages", arguments: {} },
    }));
    expect(JSON.parse(fresh.result!.content[0].text).messages.map((m: { text: string }) => m.text)).toEqual(["새 사람 글"]);

    const answered = await reply(rpc(assistant.key, {
      jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "send_message", arguments: { text: "확인했습니다" } },
    }));
    expect(JSON.parse(answered.result!.content[0].text).ok).toBe(true);
    const human = await call(`/api/rooms/${createdRoom}/messages?since=0`, { key: space.key, origin: local });
    expect((await human.json<{ messages: { text: string }[] }>()).messages.map((m) => m.text)).toContain("확인했습니다");
  });
});
