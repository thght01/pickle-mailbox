// Choice-button cards: choices on send (API + MCP), owner-only choose with an automatic reply. Local workerd + local D1 only.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanChoices } from "../src/policy";
import worker, { newKey, sha256hex, type Env } from "../src/app";

const local = {
  ...env,
  KEY_EPOCH: "0",
  SIGNUP_OPEN: "invite",
  SOURCE_HASH_KEY: "source-hash-test-fixture",
  TURNSTILE_SECRET: "1x0000000000000000000000000000000AA",
} satisfies Env;
const db = env.DB;
const invite = newKey("ami_");
const testToken = "XXXX.DUMMY.TOKEN.XXXX";

type Json = Record<string, any>;
function api(path: string, method = "GET", key?: string, body?: unknown) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (key?.startsWith("amk_")) headers["x-mailbox-key"] = key;
  else if (key) headers.authorization = "Bearer " + key;
  return worker.fetch(new Request("http://127.0.0.1" + path, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  }), local);
}
async function ok(response: Promise<Response>): Promise<Json> {
  const r = await response;
  expect(r.status).toBe(200);
  return (await r.json()) as Json;
}
const mcp = (key: string | null, message: unknown, path = "/mcp") =>
  worker.fetch(new Request("http://127.0.0.1" + path, {
    method: "POST",
    headers: { "content-type": "application/json", ...(key ? { authorization: "Bearer " + key } : {}) },
    body: JSON.stringify(message),
  }), local);
beforeEach(async () => {
  await db.batch(
    ["DELETE FROM spaces", "DELETE FROM invite_codes", "DELETE FROM rate_hits", "DELETE FROM mailbox_meta"].map((sql) =>
      db.prepare(sql),
    ),
  );
  await db
    .prepare("INSERT INTO invite_codes(code_hash,created_at,max_uses,expires_at) VALUES(?,unixepoch(),20,unixepoch()+300)")
    .bind(await sha256hex(invite))
    .run();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_input: string, options: RequestInit) =>
      Response.json({ success: (options.body as URLSearchParams).get("response") === testToken }),
    ),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});


const sendTool = (key: string, args: unknown, path = "/mcp") =>
  mcp(key, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "send_message", arguments: args } }, path);

async function fixture() {
  const owner = await ok(api("/api/spaces", "POST", undefined, { invite, turnstile: testToken }));
  const roomA = await ok(api("/api/rooms", "POST", owner.key, { name: "방A" }));
  const roomB = await ok(api("/api/rooms", "POST", owner.key, { name: "방B" }));
  const botA = await ok(api(`/api/rooms/${roomA.room_id}/participants`, "POST", owner.key, { name: "비서A", kind: "assistant" }));
  const guestA = await ok(api(`/api/rooms/${roomA.room_id}/participants`, "POST", owner.key, { name: "손님A", kind: "human" }));
  const other = await ok(api("/api/spaces", "POST", undefined, { invite, turnstile: testToken }));
  return { owner, roomA, roomB, botA, guestA, other };
}
const listOf = async (key: string, room: string) =>
  (await ok(api(`/api/rooms/${room}/messages?since=0`, "GET", key))).messages as Json[];
async function card(f: Awaited<ReturnType<typeof fixture>>, choices: unknown = ["A안", "B안", "C안"]) {
  const sent = await ok(api(`/api/rooms/${f.roomA.room_id}/messages`, "POST", f.botA.key, { text: "어느 쪽으로 할까요?", choices }));
  return sent.id as number;
}
const choose = (key: string | undefined, room: string, id: number | string, index: unknown = 0) =>
  api(`/api/rooms/${room}/messages/${id}/choose`, "POST", key, { index });

describe("choice-button cards", () => {
  it("accepts choices from the API and MCP, and the owner sees them with no choice yet", async () => {
    const f = await fixture();
    const id = await card(f);
    const viaMcp = await sendTool(f.botA.key, { text: "MCP로 묻습니다", choices: ["예", "아니오"] });
    expect(viaMcp.status).toBe(200);
    expect(((await viaMcp.json()) as Json).result.isError).toBeUndefined();
    const messages = await listOf(f.owner.key, f.roomA.room_id);
    expect(messages.find((m) => m.id === id)!.choices).toEqual({ options: ["A안", "B안", "C안"], chosen_index: null });
    expect(messages.find((m) => m.text === "MCP로 묻습니다")!.choices.options).toEqual(["예", "아니오"]);
    expect(messages.filter((m) => !m.choices).length).toBe(0);
  });

  it("owner chooses once: state is set and a reply '✅ 선택 완료' is posted to the card", async () => {
    const f = await fixture();
    const id = await card(f);
    const res = await ok(choose(f.owner.key, f.roomA.room_id, id, 1));
    expect(res).toMatchObject({ ok: true, chosen_index: 1 });
    const messages = await listOf(f.owner.key, f.roomA.room_id);
    expect(messages.find((m) => m.id === id)!.choices.chosen_index).toBe(1);
    const reply = messages.find((m) => m.id === res.reply_id)!;
    expect(reply).toMatchObject({ text: "✅ 선택 완료: B안", reply_to: id });
    const row = await db.prepare("SELECT chosen_index,chosen_by,chosen_at FROM message_choices WHERE message_id=?").bind(id).first<Json>();
    expect(row!.chosen_index).toBe(1);
    expect(row!.chosen_by).toBeTruthy();
    expect(row!.chosen_at).toBeGreaterThan(0);
  });

  it("refuses a second choice with 409 and posts no second reply", async () => {
    const f = await fixture();
    const id = await card(f);
    await ok(choose(f.owner.key, f.roomA.room_id, id, 0));
    const again = await choose(f.owner.key, f.roomA.room_id, id, 2);
    expect(again.status, JSON.stringify(await again.clone().json())).toBe(409);
    expect(((await again.json()) as Json).error).toBe("already_chosen");
    const messages = await listOf(f.owner.key, f.roomA.room_id);
    expect(messages.filter((m) => String(m.text).startsWith("✅ 선택 완료")).length).toBe(1);
    expect(messages.find((m) => m.id === id)!.choices.chosen_index).toBe(0);
  });

  it("two parallel choices: exactly one wins, one reply, one post charged", async () => {
    const f = await fixture();
    const id = await card(f);
    const posts = async () => (await db.prepare("SELECT COALESCE(SUM(count),0) AS n FROM rate_hits WHERE bucket='space_posts'").first<Json>())!.n as number;
    const before = await posts();
    const [a, b] = await Promise.all([choose(f.owner.key, f.roomA.room_id, id, 0), choose(f.owner.key, f.roomA.room_id, id, 1)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const winner = a.status === 200 ? 0 : 1;
    const messages = await listOf(f.owner.key, f.roomA.room_id);
    expect(messages.filter((m) => String(m.text).startsWith("✅ 선택 완료")).length).toBe(1);
    expect(messages.find((m) => m.id === id)!.choices.chosen_index).toBe(winner);
    expect(await posts()).toBe(before + 1);
  });

  it("the auto-reply is charged to the daily post quota in the same transaction", async () => {
    const f = await fixture();
    const id = await card(f);
    await db.prepare("UPDATE spaces SET daily_post_limit=1 WHERE id=(SELECT owner_id FROM rooms WHERE id=?)").bind(f.roomA.room_id).run();
    const res = await choose(f.owner.key, f.roomA.room_id, id, 0);
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(429);
    const row = await db.prepare("SELECT chosen_index FROM message_choices WHERE message_id=?").bind(id).first<Json>();
    expect(row!.chosen_index).toBeNull();
    const messages = await listOf(f.owner.key, f.roomA.room_id);
    expect(messages.some((m) => String(m.text).startsWith("✅ 선택 완료"))).toBe(false);
    // raising the quota lets the same card be chosen afterwards
    await db.prepare("UPDATE spaces SET daily_post_limit=500 WHERE id=(SELECT owner_id FROM rooms WHERE id=?)").bind(f.roomA.room_id).run();
    await ok(choose(f.owner.key, f.roomA.room_id, id, 2));
  });

  it("blocks participants, other rooms, other spaces and bad indexes", async () => {
    const f = await fixture();
    const id = await card(f);
    for (const key of [f.botA.key, f.guestA.key]) {
      const r = await choose(key, f.roomA.room_id, id);
      expect([401, 403]).toContain(r.status);
    }
    expect((await choose(undefined, f.roomA.room_id, id)).status).toBe(401);
    // the card lives in room A: pointing the owner's key at room B finds nothing
    expect((await choose(f.owner.key, f.roomB.room_id, id)).status).toBe(404);
    // another space's owner cannot touch this room
    expect([403, 404]).toContain((await choose(f.other.key, f.roomA.room_id, id)).status);
    for (const bad of [3, -1, 1.5, "0", null]) expect((await choose(f.owner.key, f.roomA.room_id, id, bad)).status).toBe(400);
    expect((await choose(f.owner.key, f.roomA.room_id, 999999)).status).toBe(404);
    const row = await db.prepare("SELECT chosen_index FROM message_choices WHERE message_id=?").bind(id).first<Json>();
    expect(row!.chosen_index).toBeNull();
    expect((await listOf(f.owner.key, f.roomA.room_id)).length).toBe(1);
  });

  it("rejects empty, more than 6, long, non-string and HTML-tag choices with 400", async () => {
    const f = await fixture();
    const path = `/api/rooms/${f.roomA.room_id}/messages`;
    // send attempts are rate limited per participant, so the API checks a few shapes and the validator covers the rest
    for (const choices of [[], ["1", "2", "3", "4", "5", "6", "7"], ["<b>굵게</b>"]]) {
      const r = await api(path, "POST", f.botA.key, { text: "질문 " + JSON.stringify(choices).length, choices });
      expect(r.status, JSON.stringify(choices)).toBe(400);
      expect(((await r.json()) as Json).error).toBe("choices_invalid");
    }
    for (const choices of [[], ["1", "2", "3", "4", "5", "6", "7"], ["가".repeat(61)], [1], [""], "A", {}, ["<b>굵게</b>"], ["<img src=x onerror=1>"], ["a\u0000b"]]) {
      expect(() => cleanChoices(choices), JSON.stringify(choices)).toThrow("choices_invalid");
    }
    expect(cleanChoices(undefined)).toBeNull();
    const viaMcp = await sendTool(f.botA.key, { text: "도구로 질문", choices: [] });
    expect(JSON.parse(((await viaMcp.json()) as Json).result.content[0].text).error).toBe("choices_invalid");
    // exactly 6 labels of exactly 60 characters is fine, and a message without choices stays plain
    await ok(api(path, "POST", f.botA.key, { text: "경계값", choices: ["나".repeat(60), "2", "3", "4", "5", "6"] }));
    await ok(api(path, "POST", f.botA.key, { text: "그냥 글" }));
    const messages = await listOf(f.owner.key, f.roomA.room_id);
    expect(messages.map((m) => m.text)).toEqual(["경계값", "그냥 글"]);
    expect(messages[1].choices).toBeUndefined();
  });

  it("stores labels as text only (no markup is added to the reply)", async () => {
    const f = await fixture();
    const id = await card(f, ["a > b 인가요", "&lt;ok"]);
    const res = await ok(choose(f.owner.key, f.roomA.room_id, id, 0));
    const messages = await listOf(f.owner.key, f.roomA.room_id);
    expect(messages.find((m) => m.id === res.reply_id)!.text).toBe("✅ 선택 완료: a > b 인가요");
  });
});
