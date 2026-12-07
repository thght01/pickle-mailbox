// v2.8 방 도구: 검색 · 북마크 · 진행 단계 · 연결 상태 대시보드.
// 모두 공간 열쇠로만 열리고, 방 격리·보존 기간·키 세대는 기존 가드를 그대로 쓴다.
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

type Json = Record<string, unknown> & {
  error?: string;
  id?: number;
  key?: string;
  space_id?: string;
  room_id?: string;
  participant_id?: string;
  stage?: string | null;
  bookmarked?: boolean;
  already?: boolean;
  count?: number;
  messages?: { id: number; sender: string; text: string; stage: string | null; filename: string | null }[];
  bookmarks?: { message_id: number; created_at: number }[];
  participants?: { participant_id: string; name: string; status: string | null; sent_today: number; posts_today: number }[];
  summary?: Record<string, number>;
  limits?: { send_day: number };
};

function call(path: string, method = "GET", key?: string, body?: unknown) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (key?.startsWith("amk_")) headers["x-mailbox-key"] = key;
  else if (key) headers.authorization = "Bearer " + key;
  return worker.fetch(
    new Request("http://127.0.0.1" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }),
    local,
  );
}
async function ok(response: Promise<Response>): Promise<Json> {
  const r = await response;
  expect(r.status).toBe(200);
  return (await r.json()) as Json;
}
async function denied(response: Promise<Response>, status: number, code: string) {
  const r = await response;
  expect(r.status).toBe(status);
  expect(((await r.json()) as Json).error).toBe(code);
}
const signup = () => ok(call("/api/spaces", "POST", undefined, { invite, turnstile: testToken }));
const room = (key: string, name = "도구방") => ok(call("/api/rooms", "POST", key, { name }));
const member = (roomId: string, key: string, name: string, ai_type = "muse") =>
  ok(call(`/api/rooms/${roomId}/participants`, "POST", key, { name, kind: "assistant", ai_type }));
const post = (roomId: string, key: string, body: Record<string, unknown>) =>
  call(`/api/rooms/${roomId}/messages`, "POST", key, body);
const enc = encodeURIComponent;

beforeEach(async () => {
  await db.batch(
    [
      "DELETE FROM message_bookmarks",
      "DELETE FROM message_files",
      "DELETE FROM message_images",
      "DELETE FROM message_choices",
      "DELETE FROM messages",
      "DELETE FROM send_tickets",
      "DELETE FROM board_items",
      "DELETE FROM participants",
      "DELETE FROM rooms",
      "DELETE FROM spaces",
      "DELETE FROM rate_hits",
      "DELETE FROM mailbox_meta",
      "DELETE FROM invite_codes",
    ].map((sql) => db.prepare(sql)),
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

async function seed() {
  const space = await signup();
  const key = space.key as string;
  const r = await room(key);
  const roomId = r.room_id as string;
  const bot = await member(roomId, key, "뮤즈", "muse");
  const ownerPost = await ok(post(roomId, key, { text: "이번 주 배포 점검안 공유합니다." }));
  const botPost = await ok(post(roomId, bot.key as string, { text: "검수 결과 문제 없습니다.", reply_to: ownerPost.id }));
  return { key, roomId, bot, ownerPost, botPost };
}

describe("방 검색", () => {
  it("본문·작성자·파일명을 찾고, 결과에 단계·파일명을 함께 준다", async () => {
    const { key, roomId, ownerPost } = await seed();
    await db.prepare(
      "INSERT INTO message_files(message_id,room_id,owner_id,filename,mime,bytes,sha256,data,created_at)" +
        " VALUES(?,?,?,?,?,?,?,?,unixepoch())",
    ).bind(ownerPost.id, roomId, "sp_owner", "배포체크리스트.pdf", "application/pdf", 1, "a".repeat(64), new Uint8Array([1])).run();

    const byBody = await ok(call(`/api/rooms/${enc(roomId)}/search?q=${enc("배포 점검")}`, "GET", key));
    expect(byBody.count).toBe(1);
    expect(byBody.messages?.[0]).toMatchObject({ id: ownerPost.id, sender: "공간 주인", stage: null });

    const bySender = await ok(call(`/api/rooms/${enc(roomId)}/search?q=${enc("뮤즈")}`, "GET", key));
    expect(bySender.messages?.map((m) => m.sender)).toEqual(["뮤즈"]);

    const byFile = await ok(call(`/api/rooms/${enc(roomId)}/search?q=${enc("체크리스트")}`, "GET", key));
    expect(byFile.messages?.[0]?.filename).toBe("배포체크리스트.pdf");
  });

  it("다른 방의 글은 찾지 않고, 빈 검색어·너무 긴 검색어·다른 방 열쇠는 거절한다", async () => {
    const { key, roomId } = await seed();
    const other = await room(key, "다른 방");
    await ok(post(other.room_id as string, key, { text: "다른 방의 비밀 메모" }));
    const outsider = await ok(call(`/api/rooms/${other.room_id}/participants`, "POST", key,
      { name: "바깥사람", kind: "assistant", ai_type: "muse" }));

    const miss = await ok(call(`/api/rooms/${enc(roomId)}/search?q=${enc("비밀 메모")}`, "GET", key));
    expect(miss.count).toBe(0);
    await denied(call(`/api/rooms/${enc(roomId)}/search?q=`, "GET", key), 400, "invalid");
    await denied(call(`/api/rooms/${enc(roomId)}/search?q=${enc("가".repeat(61))}`, "GET", key), 400, "invalid");
    await denied(call(`/api/rooms/${enc(roomId)}/search?q=${enc("검수")}`, "GET", outsider.key as string), 403, "forbidden");
  });

  it("LIKE 기호(%, _)는 글자 그대로 찾는다", async () => {
    const { key, roomId } = await seed();
    await ok(post(roomId, key, { text: "할인율 50% 적용" }));
    const hit = await ok(call(`/api/rooms/${enc(roomId)}/search?q=${enc("50%")}`, "GET", key));
    expect(hit.count).toBe(1);
    const miss = await ok(call(`/api/rooms/${enc(roomId)}/search?q=${enc("5%적")}`, "GET", key));
    expect(miss.count).toBe(0);
  });
});

describe("북마크", () => {
  it("추가·목록·해제가 되고 같은 글을 두 번 넣어도 오류가 아니다", async () => {
    const { key, roomId, ownerPost, botPost } = await seed();
    const added = await ok(call(`/api/rooms/${enc(roomId)}/bookmarks`, "POST", key, { message_id: botPost.id }));
    expect(added.bookmarked).toBe(true);
    const again = await ok(call(`/api/rooms/${enc(roomId)}/bookmarks`, "POST", key, { message_id: botPost.id }));
    expect(again).toMatchObject({ bookmarked: true, already: true });

    const list = await ok(call(`/api/rooms/${enc(roomId)}/bookmarks`, "GET", key));
    expect(list.bookmarks?.map((b) => b.message_id)).toEqual([botPost.id]);

    await ok(call(`/api/rooms/${enc(roomId)}/bookmarks/${botPost.id}`, "DELETE", key));
    const after = await ok(call(`/api/rooms/${enc(roomId)}/bookmarks`, "GET", key));
    expect(after.count).toBe(0);
    await denied(call(`/api/rooms/${enc(roomId)}/bookmarks/${ownerPost.id}`, "DELETE", key), 404, "not_found");
  });

  it("다른 방 글·없는 글은 not_found이고 다른 방 열쇠는 쓸 수 없다", async () => {
    const { key, roomId } = await seed();
    const other = await room(key, "다른 방");
    const foreign = await ok(post(other.room_id as string, key, { text: "남의 방 글" }));
    const outsider = await ok(call(`/api/rooms/${other.room_id}/participants`, "POST", key,
      { name: "바깥사람", kind: "assistant", ai_type: "muse" }));
    await denied(call(`/api/rooms/${enc(roomId)}/bookmarks`, "POST", key, { message_id: foreign.id }), 404, "not_found");
    await denied(call(`/api/rooms/${enc(roomId)}/bookmarks`, "POST", key, { message_id: 999999 }), 404, "not_found");
    await denied(call(`/api/rooms/${enc(roomId)}/bookmarks`, "POST", outsider.key as string, { message_id: foreign.id }), 403, "forbidden");
  });
});

describe("진행 단계 배지", () => {
  it("단계를 정하고 글 읽기에 실려 오며, 지우면 null이 된다", async () => {
    const { key, roomId, botPost } = await seed();
    const set = await ok(call(`/api/rooms/${enc(roomId)}/messages/${botPost.id}/stage`, "PATCH", key, { stage: "review" }));
    expect(set).toMatchObject({ id: botPost.id, stage: "review" });

    const seen = await ok(call(`/api/rooms/${enc(roomId)}/messages?latest=1`, "GET", key));
    const row = (seen.messages as unknown as { id: number; stage: string | null }[]).find((m) => m.id === botPost.id);
    expect(row?.stage).toBe("review");

    const cleared = await ok(call(`/api/rooms/${enc(roomId)}/messages/${botPost.id}/stage`, "PATCH", key, { stage: null }));
    expect(cleared.stage).toBe(null);
  });

  it("없는 단계·없는 글·다른 방 글은 거절한다", async () => {
    const { key, roomId, botPost } = await seed();
    await denied(call(`/api/rooms/${enc(roomId)}/messages/${botPost.id}/stage`, "PATCH", key, { stage: "urgent" }), 400, "invalid");
    await denied(call(`/api/rooms/${enc(roomId)}/messages/999999/stage`, "PATCH", key, { stage: "done" }), 404, "not_found");
    const other = await room(key, "다른 방");
    const foreign = await ok(post(other.room_id as string, key, { text: "남의 방 글" }));
    await denied(call(`/api/rooms/${enc(roomId)}/messages/${foreign.id}/stage`, "PATCH", key, { stage: "done" }), 404, "not_found");
  });
});

describe("연결 상태 대시보드", () => {
  it("참가자별 상태·마지막 활동·오늘 전송량과 한도(200)를 준다", async () => {
    const { key, roomId, bot } = await seed();
    await db.prepare("UPDATE participants SET status='working',status_task='검수',status_at=unixepoch() WHERE id=?")
      .bind(bot.participant_id).run();
    const day = Math.floor(Date.now() / 1000);
    const dayStart = day - (day % 86400);
    await db.prepare("INSERT INTO rate_hits(bucket,subject,window_start,count) VALUES('send_day',?,?,7)" +
      " ON CONFLICT(bucket,subject,window_start) DO UPDATE SET count=7")
      .bind(bot.participant_id, dayStart).run();

    const data = await ok(call(`/api/rooms/${enc(roomId)}/presence`, "GET", key));
    expect(data.limits?.send_day).toBe(200);
    expect(data.summary).toMatchObject({ working: 1 });
    const row = data.participants?.find((p) => p.participant_id === bot.participant_id);
    expect(row).toMatchObject({ name: "뮤즈", status: "working", sent_today: 7, posts_today: 1 });
    expect(data.participants?.some((p) => p.name === "공간 주인")).toBe(false);
  });
});

describe("초대받은 사람(참가자 열쇠) 방 도구", () => {
  it("사람 참가자는 자기 방에서 검색·북마크·단계·상태를 쓸 수 있다", async () => {
    const { key, roomId, botPost } = await seed();
    const human = await ok(call(`/api/rooms/${roomId}/participants`, "POST", key,
      { name: "회장님", kind: "human" }));

    const found = await ok(call(`/api/rooms/${enc(roomId)}/search?q=${enc("검수")}`, "GET", human.key as string));
    expect(found.count).toBe(1);

    const added = await ok(call(`/api/rooms/${enc(roomId)}/bookmarks`, "POST", human.key as string, { message_id: botPost.id }));
    expect(added.bookmarked).toBe(true);
    const list = await ok(call(`/api/rooms/${enc(roomId)}/bookmarks`, "GET", human.key as string));
    expect(list.count).toBe(1);

    const staged = await ok(call(`/api/rooms/${enc(roomId)}/messages/${botPost.id}/stage`, "PATCH", human.key as string, { stage: "approval" }));
    expect(staged.stage).toBe("approval");

    const presence = await ok(call(`/api/rooms/${enc(roomId)}/presence`, "GET", human.key as string));
    expect(presence.participants?.some((p) => p.name === "뮤즈")).toBe(true);
  });

  it("비서 열쇠도 자기 방 도구를 쓰고, 다른 방 참가자는 거절한다", async () => {
    const { key, roomId, bot, botPost } = await seed();
    const other = await room(key, "다른 방");
    const outsider = await ok(call(`/api/rooms/${other.room_id}/participants`, "POST", key,
      { name: "바깥사람", kind: "human" }));

    const botPresence = await ok(call(`/api/rooms/${enc(roomId)}/presence`, "GET", bot.key as string));
    expect(botPresence.participants?.some((p) => p.name === "뮤즈")).toBe(true);
    await denied(call(`/api/rooms/${enc(roomId)}/search?q=${enc("검수")}`, "GET", outsider.key as string), 403, "forbidden");
    await denied(call(`/api/rooms/${enc(roomId)}/bookmarks`, "POST", outsider.key as string, { message_id: botPost.id }), 403, "forbidden");
  });
});
