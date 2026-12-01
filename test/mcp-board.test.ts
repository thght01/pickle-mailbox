// MCP read_board: room-scoped, read-only view of board items. Local workerd + local D1 only.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker, { newKey, sha256hex, type Env, type Participant } from "../src/app";
import { readRoomBoard } from "../src/board";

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
const readBoard = (key: string | null, path = "/mcp") =>
  mcp(key, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "read_board", arguments: {} } }, path);
async function boardOf(key: string) {
  const r = await readBoard(key);
  expect(r.status).toBe(200);
  const body = (await r.json()) as Json;
  expect(body.result.isError).toBeUndefined();
  return JSON.parse(body.result.content[0].text) as Json;
}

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

async function fixture() {
  const owner = await ok(api("/api/spaces", "POST", undefined, { invite, turnstile: testToken }));
  const roomA = await ok(api("/api/rooms", "POST", owner.key, { name: "방A" }));
  const roomB = await ok(api("/api/rooms", "POST", owner.key, { name: "방B" }));
  const botA = await ok(api(`/api/rooms/${roomA.room_id}/participants`, "POST", owner.key, { name: "비서A", kind: "assistant" }));
  const botB = await ok(api(`/api/rooms/${roomB.room_id}/participants`, "POST", owner.key, { name: "비서B", kind: "assistant" }));
  const add = (body: Json) => ok(api("/api/board", "POST", owner.key, body));
  await add({ title: "A방 업무", room_id: roomA.room_id, status: "doing", assignee_id: botA.participant_id, due_date: "2026-12-05", note: "A 메모" });
  await add({ title: "B방 비공개 업무", room_id: roomB.room_id, note: "B 메모" });
  await add({ title: "공간 전체 업무" });
  return { owner, roomA, roomB, botA, botB };
}

describe("MCP read_board", () => {
  it("is listed as a read-only tool with no arguments", async () => {
    const { botA } = await fixture();
    const r = await mcp(botA.key, { jsonrpc: "2.0", id: 1, method: "tools/list" });
    const tools = ((await r.json()) as Json).result.tools as Json[];
    const tool = tools.find((t) => t.name === "read_board")!;
    expect(tool.annotations.readOnlyHint).toBe(true);
    expect(tool.inputSchema.properties).toEqual({});
  });

  it("returns only this room's items and hides assignee ids, other rooms and space-level items", async () => {
    const { botA, botB, roomA } = await fixture();
    const a = await boardOf(botA.key);
    expect(a.room.name).toBe("방A");
    expect(a.items).toHaveLength(1);
    expect(a.items[0]).toMatchObject({
      title: "A방 업무", status: "doing", assignee_name: "비서A", due_date: "2026-12-05", note: "A 메모",
    });
    expect(a.counts).toEqual({ todo: 0, doing: 1, review: 0, done: 0, total: 1 });
    const text = JSON.stringify(a);
    for (const hidden of ["B방", "B 메모", "공간 전체", "assignee_id", "room_id", botA.participant_id, botB.participant_id, roomA.room_id]) {
      expect(text, hidden).not.toContain(hidden);
    }
    const b = await boardOf(botB.key);
    expect(b.items.map((i: Json) => i.title)).toEqual(["B방 비공개 업무"]);
  });

  it("refuses a missing, wrong, cross-room or revoked key", async () => {
    const { owner, botA, botB, roomA } = await fixture();
    expect((await readBoard(null)).status).toBe(401);
    expect((await readBoard(newKey("amk_"))).status).toBe(401);
    // a live key from another room cannot be pointed at this room
    expect((await readBoard(botB.key, `/r/${roomA.room_id}/mcp`)).status).toBe(401);
    // the owner's space key is not a participant key
    expect((await readBoard(owner.key)).status).toBe(401);
    await ok(api(`/api/rooms/${roomA.room_id}/participants/${botA.participant_id}/revoke`, "POST", owner.key));
    expect((await readBoard(botA.key)).status).toBe(401);
  });

  it("does not change the board and leaves the owner's full board unchanged", async () => {
    const { owner, botA } = await fixture();
    const before = await ok(api("/api/board", "GET", owner.key));
    await boardOf(botA.key);
    const after = await ok(api("/api/board", "GET", owner.key));
    expect(after.items).toEqual(before.items);
    expect(after.counts.total).toBe(3);
  });

  it("the final guard refuses an owner participant row, like the initial auth", async () => {
    const { botA, roomA } = await fixture();
    const bot = await db.prepare("SELECT p.*,r.name AS room_name,r.owner_id AS space_id,r.owner_id AS room_owner,(SELECT retention_days FROM spaces WHERE id=r.owner_id) AS retention_days,(SELECT retention_rev FROM spaces WHERE id=r.owner_id) AS retention_rev FROM participants p JOIN rooms r ON r.id=p.room_id WHERE p.id=?")
      .bind(botA.participant_id).first<Participant>();
    const ownerRow = await db.prepare("SELECT * FROM participants WHERE room_id=? AND is_owner=1").bind(roomA.room_id).first<Participant>();
    expect(ownerRow).not.toBeNull();
    const asOwner = { ...bot!, id: ownerRow!.id, key_hash: ownerRow!.key_hash, key_epoch: ownerRow!.key_epoch } as Participant;
    await expect(readRoomBoard(local, asOwner)).rejects.toMatchObject({ code: "forbidden" });
    const ok_ = await readRoomBoard(local, bot!);
    expect(ok_.items).toHaveLength(1);
  });
});
