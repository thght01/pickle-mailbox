// v2.8 방 도구 — 메시지 검색, 북마크, 진행 단계 배지, 연결 상태 대시보드.
// 모두 공간 열쇠(spaceCredential)로만 열린다: 방 격리·보존 기간·키 세대 검사는 기존 가드 그대로 쓴다.

import { json, nowSeconds, type Env } from "./app";
import { retentionCutoff, retentionGuard } from "./retention";
import { LIMITS, participantDailySendLimit, Refused } from "./policy";
import { refusal, requireSql } from "./transaction";

/** spaceCredential이 돌려주는 값 가운데 이 파일이 쓰는 부분만. */
export type RoomToolsSpace = {
  id: string;
  guard: D1PreparedStatement;
  retentionDays: number | null;
  retentionRev: number;
  /** 참가자(사람) 열쇠로 들어온 쓰기에서 함께 실행할 공간 예산 가드·차감 문장. */
  extra?: D1PreparedStatement[];
};

export const MESSAGE_STAGES = ["draft", "review", "approval", "done"] as const;
export type MessageStage = (typeof MESSAGE_STAGES)[number];
export const STAGE_LABELS: Record<MessageStage, string> = {
  draft: "초안",
  review: "검수중",
  approval: "승인대기",
  done: "완료",
};
const STAGE_SET = new Set<string>(MESSAGE_STAGES);

export const SEARCH_MIN_CHARS = 1;
export const SEARCH_MAX_CHARS = 60;
export const SEARCH_LIMIT = 50;
export const BOOKMARK_LIMIT = 300;
export const PRESENCE_LIMIT = 60;

const CONTROLS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

function roomGuards(db: D1Database, space: RoomToolsSpace, room: string): D1PreparedStatement[] {
  return [
    space.guard,
    requireSql(db, "not_found", "EXISTS(SELECT 1 FROM rooms WHERE id=? AND owner_id=?)", room, space.id),
    retentionGuard(db, space.id, space.retentionDays, space.retentionRev),
    ...(space.extra ?? []),
  ];
}

function messageIdOf(value: unknown): number {
  const raw = typeof value === "number" ? value : typeof value === "string" && /^[1-9]\d{0,15}$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(raw) || raw < 1) throw new Refused("not_found");
  return raw;
}

/** 검색어는 짧은 한 줄이다. 비밀 패턴 검사는 하지 않는다(찾는 말 자체가 검색 대상일 수 있다). */
function searchTerm(value: string | null): string {
  if (value === null) throw new Refused("invalid");
  const text = value.replace(/[\r\n]+/g, " ").normalize("NFC").trim();
  if (!text || CONTROLS.test(text) || [...text].length < SEARCH_MIN_CHARS || [...text].length > SEARCH_MAX_CHARS)
    throw new Refused("invalid");
  return text;
}

/** LIKE에서 %·_·\는 글자 그대로 찾는다. */
const likePattern = (term: string) => "%" + term.replace(/[\\%_]/g, (ch) => "\\" + ch) + "%";

type MessageRow = {
  id: number;
  sender: string;
  sender_kind: string;
  ai_type: string | null;
  text: string;
  created_at: number;
  reply_to: number | null;
  stage: string | null;
  filename: string | null;
};

/**
 * 방 안 검색: 본문·작성자 이름·첨부 파일명을 한 번에 찾는다.
 * 보존 기간 안의 글만, 최신 순 최대 50건. 결과는 검색 패널에 그대로 보여 줄 만큼만 잘라 낸다.
 */
export async function searchMessages(env: Env, space: RoomToolsSpace, room: string, rawQuery: string | null) {
  const term = searchTerm(rawQuery);
  const db = env.DB;
  const now = nowSeconds();
  const cutoff = retentionCutoff(space.retentionDays, now);
  const like = likePattern(term);
  const results = await db.batch([
    ...roomGuards(db, space, room),
    db.prepare(
      "SELECT m.id,COALESCE(a.name,p.name) AS sender,COALESCE(a.kind,p.kind) AS sender_kind," +
        " COALESCE(a.ai_type,p.ai_type) AS ai_type,substr(m.body,1,240) AS text,m.created_at,m.reply_to," +
        " m.stage,(SELECT f.filename FROM message_files f WHERE f.message_id=m.id) AS filename" +
        " FROM messages m LEFT JOIN participants p ON p.id=m.participant_id" +
        " LEFT JOIN participants a ON a.id=m.relayed_for" +
        " WHERE m.room_id=?1 AND m.created_at>?2 AND (" +
        " m.body LIKE ?3 ESCAPE '\\' OR COALESCE(a.name,p.name) LIKE ?3 ESCAPE '\\'" +
        " OR EXISTS(SELECT 1 FROM message_files f WHERE f.message_id=m.id AND f.filename LIKE ?3 ESCAPE '\\')" +
        " ) ORDER BY m.id DESC LIMIT " + SEARCH_LIMIT,
    ).bind(room, cutoff, like),
  ]).catch((e) => {
    throw refusal(e) ?? e;
  });
  const rows = results.at(-1)!.results as unknown as MessageRow[];
  return json({
    query: term,
    count: rows.length,
    limit: SEARCH_LIMIT,
    messages: rows.map((row) => ({ ...row, stage: row.stage ?? null })),
  });
}

/** 북마크 목록은 id만 돌려준다. 타임라인은 state.messages 안의 글에 별을 표시한다. */
export async function readBookmarks(env: Env, space: RoomToolsSpace, room: string) {
  const db = env.DB;
  const now = nowSeconds();
  const cutoff = retentionCutoff(space.retentionDays, now);
  const results = await db.batch([
    ...roomGuards(db, space, room),
    db.prepare(
      "SELECT b.message_id,b.created_at FROM message_bookmarks b JOIN messages m ON m.id=b.message_id" +
        " WHERE b.space_id=?1 AND b.room_id=?2 AND m.room_id=?2 AND m.created_at>?3" +
        " ORDER BY b.created_at DESC LIMIT " + BOOKMARK_LIMIT,
    ).bind(space.id, room, cutoff),
  ]).catch((e) => {
    throw refusal(e) ?? e;
  });
  const rows = results.at(-1)!.results as unknown as { message_id: number; created_at: number }[];
  return json({ bookmarks: rows, count: rows.length, limit: BOOKMARK_LIMIT });
}

export async function addBookmark(env: Env, space: RoomToolsSpace, room: string, body: Record<string, unknown>) {
  const db = env.DB;
  const id = messageIdOf(body.message_id);
  const now = nowSeconds();
  const cutoff = retentionCutoff(space.retentionDays, now);
  const inserted = (await db.batch([
    ...roomGuards(db, space, room),
    db.prepare(
      "INSERT INTO message_bookmarks(message_id,room_id,space_id,created_by,created_at)" +
        " SELECT ?1,?2,?3,?3,?4 WHERE EXISTS(SELECT 1 FROM messages WHERE id=?1 AND room_id=?2 AND created_at>?5)" +
        " ON CONFLICT(space_id,message_id) DO NOTHING RETURNING message_id",
    ).bind(id, room, space.id, now, cutoff),
  ]).catch((e) => {
    throw refusal(e) ?? e;
  })).at(-1)!;
  if (inserted.results.length) return json({ bookmarked: true, message_id: id });
  // 이미 있으면 그대로 true, 글이 없으면 not_found (이미 저장된 것을 다시 눌러도 오류가 아니다).
  const existing = await db.prepare(
    "SELECT 1 FROM message_bookmarks b JOIN messages m ON m.id=b.message_id" +
      " WHERE b.space_id=? AND b.room_id=? AND b.message_id=? AND m.created_at>?",
  ).bind(space.id, room, id, cutoff).first();
  if (!existing) throw new Refused("not_found");
  return json({ bookmarked: true, message_id: id, already: true });
}

export async function removeBookmark(env: Env, space: RoomToolsSpace, room: string, rawId: string) {
  const db = env.DB;
  const id = messageIdOf(rawId);
  const deleted = (await db.batch([
    ...roomGuards(db, space, room),
    db.prepare("DELETE FROM message_bookmarks WHERE space_id=? AND room_id=? AND message_id=? RETURNING message_id")
      .bind(space.id, room, id),
  ]).catch((e) => {
    throw refusal(e) ?? e;
  })).at(-1)!;
  if (!deleted.results.length) throw new Refused("not_found");
  return json({ bookmarked: false, message_id: id });
}

/** 진행 단계: null/""이면 배지를 지운다. */
export async function setMessageStage(
  env: Env, space: RoomToolsSpace, room: string, rawId: string, body: Record<string, unknown>,
) {
  const db = env.DB;
  const id = messageIdOf(rawId);
  const value = body.stage;
  if (value === undefined || typeof value === "boolean" || (typeof value !== "string" && value !== null))
    throw new Refused("invalid");
  const stage = value === null || value === "" ? null : value;
  if (stage !== null && (typeof stage !== "string" || !STAGE_SET.has(stage))) throw new Refused("invalid");
  const now = nowSeconds();
  const cutoff = retentionCutoff(space.retentionDays, now);
  const updated = (await db.batch([
    ...roomGuards(db, space, room),
    db.prepare(
      "UPDATE messages SET stage=?1 WHERE id=?2 AND room_id=?3 AND created_at>?4 RETURNING id,stage",
    ).bind(stage, id, room, cutoff),
  ]).catch((e) => {
    throw refusal(e) ?? e;
  })).at(-1)!;
  const row = updated.results[0] as { id: number; stage: string | null } | undefined;
  if (!row) throw new Refused("not_found");
  return json({ id: row.id, stage: row.stage });
}

/**
 * 연결 상태 대시보드: 참가자별 지금 상태(일하는중·쉬는중·회의중·끝), 마지막 활동, 오늘 전송량/한도.
 * 한도가 켜져 있으면 전송 시도 수, 꺼져 있으면 오늘 올라온 글 수를 표시한다.
 */
export async function readPresence(env: Env, space: RoomToolsSpace, room: string) {
  const db = env.DB;
  const now = nowSeconds();
  const cutoff = retentionCutoff(space.retentionDays, now);
  const day = now - (now % 86400);
  const minuteStart = now - (now % 60);
  const dailyLimit = participantDailySendLimit(env.PARTICIPANT_DAILY_SEND_LIMIT);
  const results = await db.batch([
    ...roomGuards(db, space, room),
    db.prepare(
      "SELECT p.id AS participant_id,p.name,p.kind,p.ai_type,p.delivery,p.is_owner,p.revoked," +
        " COALESCE(p.interval_minutes,10) AS interval_minutes," +
        " p.status,p.status_task,p.status_at,p.first_read_at,p.last_read_at," +
        " (SELECT MAX(m.created_at) FROM messages m WHERE m.participant_id=p.id AND m.room_id=?1 AND m.created_at>?2)" +
        "   AS last_post_at," +
        " (SELECT substr(m.body,1,120) FROM messages m WHERE m.participant_id=p.id AND m.room_id=?1 AND m.created_at>?2" +
        "   ORDER BY m.id DESC LIMIT 1) AS last_post_text," +
        " (SELECT COUNT(*) FROM messages m WHERE m.participant_id=p.id AND m.room_id=?1 AND m.created_at>=?3)" +
        "   AS posts_today," +
        " (SELECT r.count FROM rate_hits r WHERE r.bucket='send_day' AND r.subject=p.id AND r.window_start=?4)" +
        "   AS send_day_count," +
        " (SELECT r.count FROM rate_hits r WHERE r.bucket='send' AND r.subject=p.id AND r.window_start=?5)" +
        "   AS send_minute_count" +
        " FROM participants p WHERE p.room_id=?1 AND p.is_owner=0 ORDER BY p.kind,p.created_at,p.rowid LIMIT " +
        PRESENCE_LIMIT,
    ).bind(room, cutoff, day, day, minuteStart),
  ]).catch((e) => {
    throw refusal(e) ?? e;
  });
  const rows = results.at(-1)!.results as unknown as Record<string, unknown>[];
  const summary: Record<string, number> = { working: 0, resting: 0, meeting: 0, off: 0, none: 0 };
  const participants = rows.map((row) => {
    const status = typeof row.status === "string" ? row.status : null;
    summary[status && status in summary ? status : "none"] += 1;
    const sendDay = Number(row.send_day_count ?? 0);
    const posts = Number(row.posts_today ?? 0);
    return {
      ...row,
      is_owner: Boolean(row.is_owner),
      revoked: Boolean(row.revoked),
      status,
      sent_today: dailyLimit === null ? posts : Math.max(sendDay, posts),
      posts_today: posts,
      send_minute_count: Number(row.send_minute_count ?? 0),
    };
  });
  return json({
    now,
    room,
    participants,
    summary,
    limits: { send_day: dailyLimit, send_minute: LIMITS.send[0], participants: PRESENCE_LIMIT },
  });
}
