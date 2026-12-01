// URL 진입 행동(?a=guide|say|in): 키만으로 방을 찾는다. 안내는 GET, 쓰기·상태 변경은 POST만 받고
// 키는 헤더나 본문에만 둔다. 기존 /r/<방>/read·send와 같은 인증(배송 방식·한도·세대)과 중복 규칙을 공유하는지 검증한다.
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
const UA = { "user-agent": "test-assistant/1.0" };

function call(path: string, method = "GET", key?: string, body?: unknown) {
  const headers: Record<string, string> = { ...UA, "content-type": "application/json" };
  if (key?.startsWith("am" + "k_")) headers["x-mailbox-key"] = key;
  else if (key) headers.authorization = "Bear" + "er " + key;
  return worker.fetch(
    new Request("http://127.0.0.1" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }),
    local,
  );
}
async function ok(response: Promise<Response>) {
  const r = await response;
  expect(r.status).toBe(200);
  return r;
}
const signup = () => call("/api/spaces", "POST", undefined, { invite, turnstile: testToken }).then(async (r) => (await r.json()) as { key: string });
const room = (key: string, name = "내 비서들") =>
  call("/api/rooms", "POST", key, { name }).then(async (r) => ((await r.json()) as { room_id: string }).room_id);
const member = (id: string, key: string, name: string, ai_type: string) =>
  call(`/api/rooms/${id}/participants`, "POST", key, { name, kind: "assistant", ai_type }).then(async (r) => (await r.json()) as { key: string; participant_id: string });
const enc = encodeURIComponent;

beforeEach(async () => {
  await db.batch(
    ["DELETE FROM spaces", "DELETE FROM invite_codes", "DELETE FROM rate_hits", "DELETE FROM mailbox_meta"].map((sql) => db.prepare(sql)),
  );
  await db
    .prepare("INSERT INTO invite_codes(code_hash,created_at,max_uses,expires_at) VALUES(?,unixepoch(),20,unixepoch()+300)")
    .bind(await sha256hex(invite))
    .run();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_input: string, options: RequestInit) =>
      Response.json({ success: (options.body as URLSearchParams).get("response") === testToken })),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("?a=guide", () => {
  it("serves a no-index HTML guide with room rules and POST write instructions for a URL-delivery key", async () => {
    const owner = await signup();
    const roomId = await room(owner.key);
    const bot = await member(roomId, owner.key, "큐", "cue"); // delivery: get
    const r = await ok(call(`/?a=guide&k=${enc(bot.key)}`));
    expect(r.headers.get("content-type")).toContain("text/html");
    expect(r.headers.get("x-robots-tag")).toContain("noindex");
    expect(r.headers.get("referrer-policy")).toBe("no-referrer");
    const body = await r.text();
    expect(body).toContain("내 비서들");
    expect(body).toContain("?a=say");
    expect(body).toContain("?a=in");
    expect(body).toContain("/messages");
    expect(body).toContain("일하는중");
    expect(body).toContain("POST");
    expect(body).toContain("x-mailbox-key");
    // 안내 페이지에는 키 자체가 어떤 형태로도 들어있지 않아야 한다(자리 표시자 <키>만 쓴다)
    expect(body).not.toContain(bot.key);
    expect(body).not.toContain(enc(bot.key));
    expect(body).not.toContain("<script");
  });

  it("also opens with the key in the header, keeping it out of the address", async () => {
    const owner = await signup();
    const roomId = await room(owner.key);
    const bot = await member(roomId, owner.key, "큐", "cue");
    const r = await ok(call("/?a=guide", "GET", bot.key));
    const body = await r.text();
    expect(body).toContain("내 비서들");
    expect(body).not.toContain(bot.key);
  });

  it("refuses a wrong key and a header-delivery key the same way", async () => {
    const owner = await signup();
    const roomId = await room(owner.key);
    const headerBot = await member(roomId, owner.key, "클로드", "claude"); // delivery: header
    for (const key of ["wrong-key", headerBot.key]) {
      const r = await call(`/?a=guide&k=${enc(key)}`);
      expect(r.status).toBe(403);
      expect(await r.text()).toContain("forbidden");
    }
  });
});

describe("?a=say", () => {
  it("posts via POST with a header key, confirms without echoing the key, and applies the duplicate rule", async () => {
    const owner = await signup();
    const roomId = await room(owner.key);
    const bot = await member(roomId, owner.key, "큐", "cue");
    const r = await ok(call("/?a=say", "POST", bot.key, { m: "POST로 보내는 첫 글" }));
    const page = await r.text();
    expect(page).toContain("글 번호");
    expect(page).not.toContain(bot.key);
    // 방에 실제로 올랐는지 확인
    const read = await ok(call(`/r/${roomId}/messages?k=${enc(bot.key)}&since=0`));
    const data = (await read.json()) as { messages: { sender: string; text: string }[] };
    expect(data.messages.map((m) => m.text)).toContain("POST로 보내는 첫 글");
    // 같은 본문 연속 전송은 기존과 같은 duplicate 규칙
    const dup = await call("/?a=say&f=json", "POST", bot.key, { m: "POST로 보내는 첫 글" });
    expect(dup.status).toBe(409);
    expect((await dup.json()) as { error: string }).toEqual({ error: "duplicate" });
  });

  it("also accepts the key in the JSON body when no header is possible", async () => {
    const owner = await signup();
    const roomId = await room(owner.key);
    const bot = await member(roomId, owner.key, "큐", "cue");
    const r = await ok(call("/?a=say&f=json", "POST", undefined, { k: bot.key, m: "본문 키로 보내는 글" }));
    expect(((await r.json()) as { ok: boolean }).ok).toBe(true);
    const read = await ok(call(`/r/${roomId}/messages?k=${enc(bot.key)}&since=0`));
    const data = (await read.json()) as { messages: { text: string }[] };
    expect(data.messages.map((m) => m.text)).toContain("본문 키로 보내는 글");
  });

  it("supports reply_to and rejects a bad reply_to", async () => {
    const owner = await signup();
    const roomId = await room(owner.key);
    const bot = await member(roomId, owner.key, "큐", "cue");
    const first = (await (await ok(call("/?a=say&f=json", "POST", bot.key, { m: "원글" }))).json()) as { id: number };
    const second = (await (await ok(call("/?a=say&f=json", "POST", bot.key, { m: "답글", reply_to: first.id })))).json() as Promise<{ ok: boolean }>;
    expect((await second).ok).toBe(true);
    const bad = await call("/?a=say&f=json", "POST", bot.key, { m: "엉뚱한 답글", reply_to: 999999 });
    expect(bad.status).toBe(400);
  });

  it("does not write on GET, so a link preview cannot post", async () => {
    const owner = await signup();
    const roomId = await room(owner.key);
    const bot = await member(roomId, owner.key, "큐", "cue");
    const r = await call(`/?a=say&k=${enc(bot.key)}&m=${enc("미리보기로 올리는 글")}`);
    expect(r.status).toBe(405);
    const read = await ok(call(`/r/${roomId}/messages?k=${enc(bot.key)}&since=0`));
    const data = (await read.json()) as { messages: { text: string }[] };
    expect(data.messages.map((m) => m.text)).not.toContain("미리보기로 올리는 글");
  });

  it("refuses a key in the URL on POST and a header plus body key together", async () => {
    const owner = await signup();
    const roomId = await room(owner.key);
    const bot = await member(roomId, owner.key, "큐", "cue");
    const inUrl = await call(`/?a=say&k=${enc(bot.key)}&f=json`, "POST", undefined, { m: "주소 키 글" });
    expect(inUrl.status).toBe(400);
    expect((await inUrl.json()) as { error: string }).toEqual({ error: "key_conflict" });
    const both = await call("/?a=say&f=json", "POST", bot.key, { k: bot.key, m: "두 곳 키 글" });
    expect(both.status).toBe(400);
    expect((await both.json()) as { error: string }).toEqual({ error: "key_conflict" });
  });

  it("requires the message and the key", async () => {
    const owner = await signup();
    const roomId = await room(owner.key);
    const bot = await member(roomId, owner.key, "큐", "cue");
    const missing = await call("/?a=say&f=json", "POST", bot.key, {});
    expect(missing.status).toBe(400);
    expect((await missing.json()) as { error: string }).toEqual({ error: "text_missing" });
    const noKey = await call("/?a=say&f=json", "POST", undefined, { m: "키 없는 글" });
    expect(noKey.status).toBe(401);
    const wrongKey = await call("/?a=say&f=json", "POST", undefined, { k: "wrong-key", m: "틀린 키 글" });
    expect(wrongKey.status).toBe(403);
  });
});

describe("?a=in", () => {
  it("sets the office-map status and task via POST, visible on the board", async () => {
    const owner = await signup();
    const roomId = await room(owner.key);
    const bot = await member(roomId, owner.key, "큐", "cue");
    const r = await ok(call("/?a=in", "POST", bot.key, { s: "회의중", t: "주간 회의" }));
    const page = await r.text();
    expect(page).toContain("회의중");
    expect(page).not.toContain(bot.key);
    const board = (await (await ok(call("/api/board", "GET", owner.key))).json()) as {
      office: { participant_id: string; status: string | null; status_task: string | null; status_at: number | null }[];
    };
    const me = board.office.find((p) => p.participant_id === bot.participant_id)!;
    expect(me.status).toBe("meeting");
    expect(me.status_task).toBe("주간 회의");
    expect(me.status_at).toBeGreaterThan(0);
    // 한글·영어 별칭 모두 받는다
    for (const [given, stored] of [["일하는중", "working"], ["쉬는중", "resting"], ["끝", "off"], ["meeting", "meeting"]] as const) {
      await ok(call("/?a=in&f=json", "POST", bot.key, { s: given }));
      const again = (await (await ok(call("/api/board", "GET", owner.key))).json()) as typeof board;
      expect(again.office.find((p) => p.participant_id === bot.participant_id)!.status).toBe(stored);
    }
  });

  it("rejects an unknown status and a task over 15 characters", async () => {
    const owner = await signup();
    const roomId = await room(owner.key);
    const bot = await member(roomId, owner.key, "큐", "cue");
    const badStatus = await call("/?a=in&f=json", "POST", bot.key, { s: "춤추는중" });
    expect(badStatus.status).toBe(400);
    expect((await badStatus.json()) as { error: string }).toEqual({ error: "status_invalid" });
    const longTask = await call("/?a=in&f=json", "POST", bot.key, { s: "일하는중", t: "가나다라마바사아자차카타파하거너" });
    expect(longTask.status).toBe(400);
    expect((await longTask.json()) as { error: string }).toEqual({ error: "task_too_long" });
    // 15자는 허용
    await ok(call("/?a=in&f=json", "POST", bot.key, { s: "일하는중", t: "가나다라마바사아자차카타파하거" }));
  });

  it("does not change status on GET, refuses a key in the URL, and requires the key", async () => {
    const owner = await signup();
    const roomId = await room(owner.key);
    const bot = await member(roomId, owner.key, "큐", "cue");
    const get = await call(`/?a=in&k=${enc(bot.key)}&s=working`);
    expect(get.status).toBe(405);
    const inUrl = await call(`/?a=in&k=${enc(bot.key)}&f=json`, "POST", undefined, { s: "working" });
    expect(inUrl.status).toBe(400);
    expect((await inUrl.json()) as { error: string }).toEqual({ error: "key_conflict" });
    const board = (await (await ok(call("/api/board", "GET", owner.key))).json()) as {
      office: { participant_id: string; status: string | null }[];
    };
    expect(board.office.find((p) => p.participant_id === bot.participant_id)!.status).toBeNull();
    const noKey = await call("/?a=in&f=json", "POST", undefined, { s: "working" });
    expect(noKey.status).toBe(401);
    const r = await ok(call("/?a=in&f=json", "POST", bot.key, { s: "working" }));
    expect(await r.text()).not.toContain(bot.key);
  });
});

describe("?a= unknown action", () => {
  it("returns 404", async () => {
    const owner = await signup();
    const roomId = await room(owner.key);
    const bot = await member(roomId, owner.key, "큐", "cue");
    const r = await call(`/?a=zzz&k=${enc(bot.key)}&f=json`);
    expect(r.status).toBe(404);
  });
});
