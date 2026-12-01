import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker, { newKey, sha256hex, type Env } from "../src/app";
import { BOARD_ITEM_LIMIT, OFFICE_LIMIT } from "../src/board";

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

type Reply = {
  space_id: string;
  key: string;
  room_id: string;
  participant_id: string;
  id: number;
  error: string;
  item: {
    id: number;
    title: string;
    status: string;
    assignee_id: string | null;
    assignee_name: string | null;
    due_date: string | null;
    note: string | null;
    room_id: string | null;
    room_name: string | null;
    source_message_id: number | null;
    action_url: string | null;
    action_tags: string | null;
    action_state: string | null;
  };
  action: { pending: number; done: number; passed: number };
  office: { participant_id: string; room_name: string; name: string; last_seen_at: number | null; last_text: string | null; last_text_at: number | null }[];
  items: Reply["item"][];
  counts: Record<string, number>;
  rooms: { room_id: string; room_name: string; unanswered: number; assistants: { name: string }[] }[];
  reports: { message_id: number; sender: string; excerpt: string; reply_count: number }[];
  question: { id: number; text: string; sender: string };
  answers: { id: number; sender: string; text: string; reply_to: number | null }[];
  count: number;
};

function call(path: string, method = "GET", key?: string, body?: unknown, bindings: Env = local) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (key?.startsWith("amk_")) headers["x-mailbox-key"] = key;
  else if (key) headers.authorization = "Bearer " + key;
  return worker.fetch(
    new Request("http://127.0.0.1" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }),
    bindings,
  );
}
async function ok(response: Promise<Response>) {
  const r = await response;
  expect(r.status).toBe(200);
  return r.json<Reply>();
}
async function denied(response: Promise<Response>, status: number, code: string) {
  const r = await response;
  expect(r.status).toBe(status);
  expect((await r.json<Reply>()).error).toBe(code);
}
const signup = () => call("/api/spaces", "POST", undefined, { invite, turnstile: testToken });
const room = (key: string, name = "내 비서들") => ok(call("/api/rooms", "POST", key, { name }));
const member = (id: string, key: string, name: string, kind = "assistant", ai_type?: string) =>
  ok(call(`/api/rooms/${id}/participants`, "POST", key, { name, kind, ...(ai_type ? { ai_type } : {}) }));
const board = (key: string) => `/api/board`;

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

describe("board", () => {
  it("creates, lists, updates and deletes items with status counts", async () => {
    const owner = await ok(signup());
    const r = await room(owner.key);
    const pickle = await member(r.room_id, owner.key, "피클", "assistant", "pickle");
    const created = await ok(call(board(owner.key), "POST", owner.key, {
      title: "아침 브리핑 정리",
      room_id: r.room_id,
      assignee_id: pickle.participant_id,
      due_date: "2026-12-05",
      note: "어제 대화에서 나온 일정만 모으기",
      status: "doing",
    }));
    expect(created.item).toMatchObject({
      title: "아침 브리핑 정리",
      status: "doing",
      room_id: r.room_id,
      room_name: "내 비서들",
      assignee_id: pickle.participant_id,
      assignee_name: "피클",
      due_date: "2026-12-05",
      note: "어제 대화에서 나온 일정만 모으기",
    });
    const listed = await ok(call(board(owner.key), "GET", owner.key));
    expect(listed.items).toHaveLength(1);
    expect(listed.counts).toEqual({ todo: 0, doing: 1, review: 0, done: 0, total: 1 });
    expect(listed.rooms[0]).toMatchObject({ room_id: r.room_id, room_name: "내 비서들", unanswered: 0 });
    expect(listed.rooms[0].assistants.map((a) => a.name)).toEqual(["피클"]);

    const patched = await ok(call(`${board(owner.key)}/${created.item.id}`, "PATCH", owner.key, {
      status: "done",
      assignee_id: null,
      due_date: null,
      note: null,
    }));
    expect(patched.item).toMatchObject({ status: "done", assignee_id: null, assignee_name: null, due_date: null, note: null });
    const afterPatch = await ok(call(board(owner.key), "GET", owner.key));
    expect(afterPatch.counts).toMatchObject({ doing: 0, done: 1, total: 1 });
    await ok(call(`${board(owner.key)}/${created.item.id}`, "DELETE", owner.key));
    const empty = await ok(call(board(owner.key), "GET", owner.key));
    expect(empty.items).toHaveLength(0);
    await denied(call(`${board(owner.key)}/${created.item.id}`, "DELETE", owner.key), 404, "not_found");
  });

  it("validates titles, status, dates, rooms and assignees", async () => {
    const owner = await ok(signup());
    const r = await room(owner.key);
    const add = (body: Record<string, unknown>) => call(board(owner.key), "POST", owner.key, body);
    await denied(add({ title: "" }), 400, "invalid");
    await denied(add({ title: "가".repeat(161) }), 400, "invalid");
    await denied(add({ title: "줄\n바꿈" }), 400, "invalid");
    await denied(add({ title: "상태", status: "blocked" }), 400, "invalid");
    await denied(add({ title: "날짜", due_date: "2026-02-30" }), 400, "invalid");
    await denied(add({ title: "날짜", due_date: "2026/12/01" }), 400, "invalid");
    await denied(add({ title: "방", room_id: "nope" }), 400, "invalid");
    await denied(add({ title: "담당", assignee_id: "nope" }), 400, "invalid");
    await denied(add({ title: "비밀번호: abc12345" }), 400, "invalid");
    await denied(add({ title: "메모", note: "가".repeat(1001) }), 400, "invalid");
    const created = await ok(add({ title: "정상", room_id: r.room_id }));
    expect(created.item.status).toBe("todo");
    await denied(call(`${board(owner.key)}/${created.item.id}`, "PATCH", owner.key, {}), 400, "invalid");
    await denied(call(`${board(owner.key)}/999999`, "PATCH", owner.key, { title: "없음" }), 404, "not_found");
  });

  it("keeps spaces apart and accepts only the space key", async () => {
    const a = await ok(signup());
    const b = await ok(signup());
    const ra = await room(a.key, "A방");
    const rb = await room(b.key, "B방");
    const guest = await member(ra.room_id, a.key, "손님", "human", "human");
    const created = await ok(call(board(a.key), "POST", a.key, { title: "A의 일", room_id: ra.room_id }));
    expect((await ok(call(board(b.key), "GET", b.key))).items).toHaveLength(0);
    await denied(call(`${board(b.key)}/${created.item.id}`, "PATCH", b.key, { title: "가로채기" }), 404, "not_found");
    await denied(call(`${board(b.key)}/${created.item.id}`, "DELETE", b.key), 404, "not_found");
    // 다른 공간의 방·담당자를 붙일 수 없다
    await denied(call(board(b.key), "POST", b.key, { title: "남의 방", room_id: ra.room_id }), 400, "invalid");
    await denied(call(board(b.key), "POST", b.key, { title: "남의 담당", assignee_id: guest.participant_id }), 400, "invalid");
    // 초대 손님 열쇠로는 현황판을 읽을 수 없다
    await denied(call(board(guest.key), "GET", guest.key), 403, "forbidden");
    await denied(call(board(a.key), "GET"), 401, "unauthorized");
    expect(rb.room_id).not.toBe(ra.room_id);
  });

  it("links an item to a room message only inside that room", async () => {
    const owner = await ok(signup());
    const r = await room(owner.key);
    const other = await room(owner.key, "다른 방");
    const pickle = await member(r.room_id, owner.key, "피클", "assistant", "pickle");
    const posted = await ok(call(`/api/rooms/${r.room_id}/messages`, "POST", pickle.key, { text: "보고: 장보기 목록 정리했습니다" }));
    const linked = await ok(call(board(owner.key), "POST", owner.key, {
      title: "장보기 목록 확인",
      room_id: r.room_id,
      source_message_id: posted.id,
      assignee_id: pickle.participant_id,
    }));
    expect(linked.item.source_message_id).toBe(posted.id);
    await denied(
      call(board(owner.key), "POST", owner.key, { title: "엉뚱한 글", room_id: other.room_id, source_message_id: posted.id }),
      400,
      "invalid",
    );
    await denied(
      call(board(owner.key), "POST", owner.key, { title: "방 없는 글", source_message_id: posted.id }),
      400,
      "invalid",
    );
  });

  it("summarises rooms, unanswered questions and recent assistant reports", async () => {
    const owner = await ok(signup());
    const r = await room(owner.key);
    const pickle = await member(r.room_id, owner.key, "피클", "assistant", "pickle");
    const instinct = await member(r.room_id, owner.key, "인스팅트", "assistant", "instinct");
    const question = await ok(
      call(`/api/rooms/${r.room_id}/messages`, "POST", owner.key, { text: "다들, 이번 주 일정 정리해서 알려줘." }),
    );
    const first = await ok(
      call(`/api/rooms/${r.room_id}/messages`, "POST", pickle.key, { text: "화요일 병원, 금요일 회의입니다.", reply_to: question.id }),
    );
    const second = await ok(
      call(`/api/rooms/${r.room_id}/messages`, "POST", instinct.key, {
        text: "수요일 납품 일정을 추가했습니다.",
        reply_to: first.id,
      }),
    );
    const summary = await ok(call(board(owner.key), "GET", owner.key));
    expect(summary.rooms).toHaveLength(1);
    expect(summary.rooms[0].assistants.map((a) => a.name).sort()).toEqual(["인스팅트", "피클"]);
    expect(summary.reports.length).toBeGreaterThanOrEqual(2);
    expect(summary.reports[0]).toMatchObject({ message_id: second.id, sender: "인스팅트" });
    expect(summary.reports[0].excerpt).toContain("납품 일정");
    const answers = await ok(call(`/api/rooms/${r.room_id}/answers/${question.id}`, "GET", owner.key));
    expect(answers.question.text).toContain("이번 주 일정");
    expect(answers.answers.map((a) => a.sender).sort()).toEqual(["인스팅트", "피클"]);
    expect(answers.count).toBe(2);
    // 초대받은 사람도 같은 방의 답변 비교를 볼 수 있다
    const guest = await member(r.room_id, owner.key, "손님", "human", "human");
    const guestView = await ok(call(`/api/rooms/${r.room_id}/answers/${question.id}`, "GET", guest.key));
    expect(guestView.count).toBe(2);
    // 다른 방 참가자 열쇠로는 볼 수 없다
    const otherRoom = await room(owner.key, "다른 방");
    const outsider = await member(otherRoom.room_id, owner.key, "외부인", "human", "human");
    await denied(call(`/api/rooms/${r.room_id}/answers/${question.id}`, "GET", outsider.key), 403, "forbidden");
    await denied(call(`/api/rooms/${r.room_id}/answers/999999`, "GET", owner.key), 404, "not_found");
  });

  it("stops at the item cap", async () => {
    const owner = await ok(signup());
    await db
      .prepare(
        "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<?2)" +
          " INSERT INTO board_items(space_id,title,status,created_at,updated_at)" +
          " SELECT ?1,'일 '||i,'todo',unixepoch(),unixepoch() FROM n",
      )
      .bind(owner.space_id, BOARD_ITEM_LIMIT)
      .run();
    const response = await call(board(owner.key), "POST", owner.key, { title: "하나 더" });
    expect(response.status).toBe(409);
    expect((await response.json<Reply>()).error).toBe("board_full");
    const listed = await ok(call(board(owner.key), "GET", owner.key));
    expect(listed.counts.total).toBe(BOARD_ITEM_LIMIT);
  });

  it("keeps an action queue: link and tags enter pending, owner moves it to done or passed", async () => {
    const owner = await ok(signup());
    const guestOwner = await ok(signup());
    const plain = await ok(call(board(owner.key), "POST", owner.key, { title: "그냥 업무" }));
    expect(plain.item).toMatchObject({ action_url: null, action_tags: null, action_state: null });

    const made = await ok(call(board(owner.key), "POST", owner.key, {
      title: "본인 인증하기",
      action_url: "https://example.com/verify",
      action_tags: "실명인증·3분·오늘 마감",
    }));
    expect(made.item).toMatchObject({
      action_url: "https://example.com/verify",
      action_tags: "실명인증·3분·오늘 마감",
      action_state: "pending",
    });
    const second = await ok(call(board(owner.key), "POST", owner.key, { title: "서류 확인", action_tags: "1분" }));
    expect(second.item.action_state).toBe("pending");

    let listed = await ok(call(board(owner.key), "GET", owner.key));
    expect(listed.action).toEqual({ pending: 2, done: 0, passed: 0 });

    const done = await ok(call(`${board(owner.key)}/${made.item.id}`, "PATCH", owner.key, { action_state: "done" }));
    expect(done.item.action_state).toBe("done");
    await ok(call(`${board(owner.key)}/${second.item.id}`, "PATCH", owner.key, { action_state: "passed" }));
    listed = await ok(call(board(owner.key), "GET", owner.key));
    expect(listed.action).toEqual({ pending: 0, done: 1, passed: 1 });
    const back = await ok(call(`${board(owner.key)}/${made.item.id}`, "PATCH", owner.key, { action_state: "pending" }));
    expect(back.item.action_state).toBe("pending");
    const cleared = await ok(call(`${board(owner.key)}/${made.item.id}`, "PATCH", owner.key, {
      action_state: null, action_url: null, action_tags: null,
    }));
    expect(cleared.item).toMatchObject({ action_state: null, action_url: null, action_tags: null });

    for (const bad of [
      { action_state: "later" },
      { action_url: "javascript:alert(1)" },
      { action_url: "ftp://example.com/a" },
      { action_url: "https://someone@example.com/" },
      { action_url: "https://example.com/a b" },
      { action_url: "https://example.com/" + "a".repeat(500) },
      { action_tags: "줄\n바꿈" },
      { action_tags: "가".repeat(81) },
    ]) {
      await denied(call(`${board(owner.key)}/${plain.item.id}`, "PATCH", owner.key, bad), 400, "invalid");
      await denied(call(board(owner.key), "POST", owner.key, { title: "나쁜 값", ...bad }), 400, "invalid");
    }
    // 다른 공간은 건드릴 수 없다.
    await denied(
      call(`${board(guestOwner.key)}/${second.item.id}`, "PATCH", guestOwner.key, { action_state: "done" }),
      404, "not_found",
    );
  });

  it("puts a plain task into the queue when only a link or tags are PATCHed, and keeps a finished state", async () => {
    const owner = await ok(signup());
    const plain = await ok(call(board(owner.key), "POST", owner.key, { title: "나중에 링크 붙일 일" }));
    const url = `${board(owner.key)}/${plain.item.id}`;
    const linked = await ok(call(url, "PATCH", owner.key, { action_url: "https://example.com/later" }));
    expect(linked.item).toMatchObject({ action_url: "https://example.com/later", action_state: "pending" });
    await ok(call(url, "PATCH", owner.key, { action_state: "done" }));
    const retagged = await ok(call(url, "PATCH", owner.key, { action_tags: "2분" }));
    expect(retagged.item).toMatchObject({ action_tags: "2분", action_state: "done" });
    // explicit state in the same request wins, clearing both fields alone does not invent a state
    const second = await ok(call(board(owner.key), "POST", owner.key, { title: "둘째" }));
    const explicit = await ok(call(`${board(owner.key)}/${second.item.id}`, "PATCH", owner.key, { action_tags: "1분", action_state: "passed" }));
    expect(explicit.item.action_state).toBe("passed");
    const third = await ok(call(board(owner.key), "POST", owner.key, { title: "셋째" }));
    const empty = await ok(call(`${board(owner.key)}/${third.item.id}`, "PATCH", owner.key, { action_url: null, title: "셋째 고침" }));
    expect(empty.item.action_state).toBeNull();
  });

  it("lists office participants with last seen time and last message, scoped to the space", async () => {
    const owner = await ok(signup());
    const other = await ok(signup());
    const r = await room(owner.key);
    const pickle = await member(r.room_id, owner.key, "피클", "assistant", "pickle");
    const quiet = await member(r.room_id, owner.key, "조용이", "assistant", "claude");
    await room(other.key);
    const none = await ok(call(board(owner.key), "GET", owner.key));
    expect(none.office.map((p) => p.name).sort()).toEqual(["조용이", "피클"]);
    expect(none.office.every((p) => p.last_text === null && p.last_text_at === null)).toBe(true);

    const posted = await ok(call(`/api/rooms/${r.room_id}/messages`, "POST", pickle.key, { text: "보고서 초안 올렸어요" }));
    expect(posted.id).toBeGreaterThan(0);
    const after = await ok(call(board(owner.key), "GET", owner.key));
    const row = after.office.find((p) => p.participant_id === pickle.participant_id)!;
    expect(row).toMatchObject({ name: "피클", room_name: "내 비서들", last_text: "보고서 초안 올렸어요" });
    expect(row.last_text_at).toBeGreaterThan(0);
    expect(after.office.find((p) => p.participant_id === quiet.participant_id)!.last_text).toBeNull();
    const theirs = await ok(call(board(other.key), "GET", other.key));
    expect(theirs.office.some((p) => p.name === "피클")).toBe(false);
  });

  it("excludes the owner and revoked participants from the office map", async () => {
    const owner = await ok(signup());
    const r = await room(owner.key);
    const pickle = await member(r.room_id, owner.key, "피클", "assistant", "pickle");
    const quiet = await member(r.room_id, owner.key, "조용이", "assistant", "claude");
    const ownerRow = await db.prepare("SELECT id FROM participants WHERE is_owner=1").first<{ id: string }>();

    const before = await ok(call(board(owner.key), "GET", owner.key));
    expect(before.office.map((p) => p.participant_id).sort()).toEqual(
      [pickle.participant_id, quiet.participant_id].sort(),
    );
    expect(before.office.some((p) => p.participant_id === ownerRow!.id)).toBe(false);

    await db.prepare("UPDATE participants SET revoked=1 WHERE id=?").bind(quiet.participant_id).run();
    const after = await ok(call(board(owner.key), "GET", owner.key));
    expect(after.office.map((p) => p.participant_id)).toEqual([pickle.participant_id]);
  });

  it("shows only last messages inside the retention window, excluding the exact edge", async () => {
    const fixedSec = Math.floor(Date.now() / 60) * 60;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(fixedSec * 1000);
    try {
      // 가입 경로는 시간을 타는 검사가 많아서 고정 시각 대신 DB로 바로 고정구를 만든다.
      const ownerKey = newKey("ams_");
      const spaceId = `sp-edge-${fixedSec}`;
      const roomId = `rm-edge-${fixedSec}`;
    const cutoff = fixedSec - 30 * 86400; // retention_days=30
      await db.batch([
        db.prepare("INSERT INTO spaces(id,key_hash,key_epoch,retention_days,created_at,last_seen_at) VALUES(?,?,0,30,?,?)")
          .bind(spaceId, await sha256hex(ownerKey), fixedSec, fixedSec),
        db.prepare("INSERT INTO rooms(id,owner_id,name,created_at) VALUES(?,?,?,?)").bind(roomId, spaceId, "엣지 방", fixedSec),
        db.prepare("INSERT INTO participants(id,room_id,name,kind,key_hash,is_owner,created_at,key_epoch) VALUES(?,?,?,?,?,1,?,0)")
          .bind(`own-edge-${fixedSec}`, roomId, "방장", "human", await sha256hex(newKey("internal_")), fixedSec),
        db.prepare("INSERT INTO participants(id,room_id,name,kind,key_hash,is_owner,created_at,key_epoch) VALUES(?,?,?,?,?,0,?,0)")
          .bind(`bot-edge-${fixedSec}`, roomId, "피클", "assistant", await sha256hex(newKey("internal_")), fixedSec),
        db.prepare("INSERT INTO messages(room_id,participant_id,body,body_hash,created_at) VALUES(?,?,?,?,?)")
          .bind(roomId, `bot-edge-${fixedSec}`, "경계 밖 글", "h-edge", cutoff),
        db.prepare("INSERT INTO messages(room_id,participant_id,body,body_hash,created_at) VALUES(?,?,?,?,?)")
          .bind(roomId, `bot-edge-${fixedSec}`, "경계 안 글","h-inside", cutoff + 1),
      ]);
      const listed = await ok(call(board(ownerKey), "GET", ownerKey));
      const row = listed.office.find((p) => p.name === "피클")!;
      // created_at > cutoff 이므로 정확히 경계에 있는 글은 보존 기간 밖이다.
      expect(row.last_text).toBe("경계 안 글");
      expect(row.last_text_at).toBe(cutoff + 1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("caps the office map at OFFICE_LIMIT participants", async () => {
    const owner = await ok(signup());
    const r = await room(owner.key);
    const now = Math.floor(Date.now() / 1000);
    await db.batch(
      Array.from({ length: OFFICE_LIMIT + 1 }, (_, i) =>
        db.prepare("INSERT INTO participants(id,room_id,name,kind,key_hash,created_at) VALUES(?,?,?,?,?,?)")
          .bind(`cap-${i}`, r.room_id, `캡${i}`, "assistant", `cap-hash-${i}`, now + i),
      ),
    );
    const listed = await ok(call(board(owner.key), "GET", owner.key));
    expect(listed.office).toHaveLength(OFFICE_LIMIT);
    // created_at·rowid 순서대로 채우고 가장 나중 자리는 잘린다.
    expect(listed.office.some((p) => p.name === `캡${OFFICE_LIMIT}`)).toBe(false);
    expect(listed.office.some((p) => p.name === "캡0")).toBe(true);
  });
});
