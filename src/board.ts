// 현황판(업무 보드) — 공간 주인이 쓰는 작은 업무함. 방 글에서 등록하거나 현황판에서 직접 만든다.
// 읽기는 spaceCredential이 인증한 공간 열쇠 하나로만 하며, 쓰기는 space.guard와 같은 배치(트랜잭션)에서 검사한다.

import { EPOCH_NOT_LOWERED, json, nowSeconds, type Env, type Participant } from "./app";
import { spaceDailyWriteLimit } from "./budget";
import { cleanText, Refused } from "./policy";
import { retentionCutoff, retentionGuard } from "./retention";
import { takeParticipantRead } from "./traffic";
import { refusal, requireSql } from "./transaction";

export const BOARD_STATUSES = ["todo", "doing", "review", "done"] as const;
export type BoardStatus = (typeof BOARD_STATUSES)[number];
export const BOARD_STATUS_LABELS: Record<BoardStatus, string> = {
  todo: "대기",
  doing: "진행 중",
  review: "승인 대기",
  done: "완료",
};
export const BOARD_ACTION_STATES = ["pending", "done", "passed"] as const;
export type BoardActionState = (typeof BOARD_ACTION_STATES)[number];
export const BOARD_URL_CHARS = 500;
export const BOARD_TAG_CHARS = 80;
export const OFFICE_LIMIT = 60;
export const BOARD_ITEM_LIMIT = 300;
export const BOARD_TITLE_CHARS = 160;
export const BOARD_NOTE_CHARS = 1000;

const STATUS_SET = new Set<string>(BOARD_STATUSES);
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** spaceCredential이 돌려주는 값 가운데 이 파일이 쓰는 부분만. */
export type BoardSpace = {
  id: string;
  guard: D1PreparedStatement;
  retentionDays: number | null;
};

type Body = Record<string, unknown>;

export interface BoardItem {
  id: number;
  title: string;
  status: BoardStatus;
  assignee_id: string | null;
  assignee_name: string | null;
  due_date: string | null;
  note: string | null;
  action_url: string |null;
  action_tags: string | null;
  action_state: BoardActionState | null;
  room_id: string | null;
  room_name: string | null;
  source_message_id: number | null;
  created_at: number;
  updated_at: number;
}

const ITEM_COLUMNS =
  "b.id,b.title,b.status,b.assignee_id,b.assignee_name,b.due_date,b.note,b.action_url,b.action_tags,b.action_state,b.room_id," +
  " COALESCE(r.name,b.room_name) AS room_name,b.source_message_id,b.created_at,b.updated_at";
const ITEM_RETURNING =
  "id,title,status,assignee_id,assignee_name,due_date,note,action_url,action_tags,action_state,room_id,room_name,source_message_id,created_at,updated_at";

function lineText(value: unknown, limit: number): string {
  if (typeof value !== "string") throw new Refused("invalid");
  let text: string;
  try {
    text = cleanText(value);
  } catch {
    throw new Refused("invalid");
  }
  if (text.includes("\n") || [...text].length > limit) throw new Refused("invalid");
  return text;
}

function noteText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") throw new Refused("invalid");
  if (!value.trim()) return null;
  let text: string;
  try {
    text = cleanText(value);
  } catch {
    throw new Refused("invalid");
  }
  if ([...text].length > BOARD_NOTE_CHARS) throw new Refused("invalid");
  return text;
}

/** 열 링크는 http(s)만, 공백·제어문자 없이 한 줄. 비밀 주소(열쇠가 든 링크)는 넣지 않는다. */
function urlOf(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" || [...value].length > BOARD_URL_CHARS || /[\s\u0000-\u001f\u007f-\u009f]/u.test(value))
    throw new Refused("invalid");
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Refused("invalid");
  }
  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) throw new Refused("invalid");
  return value;
}

function tagsOf(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") throw new Refused("invalid");
  if (!value.trim()) return null;
  return lineText(value, BOARD_TAG_CHARS);
}

function actionStateOf(value: unknown): BoardActionState | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" || !(BOARD_ACTION_STATES as readonly string[]).includes(value)) throw new Refused("invalid");
  return value as BoardActionState;
}

function statusOf(value: unknown, fallback?: BoardStatus): BoardStatus {
  if (value === undefined || value === null || value === "") {
    if (fallback) return fallback;
    throw new Refused("invalid");
  }
  if (typeof value !== "string" || !STATUS_SET.has(value)) throw new Refused("invalid");
  return value as BoardStatus;
}

function dateOf(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string") throw new Refused("invalid");
  const match = DATE_ONLY.exec(value);
  if (!match) throw new Refused("invalid");
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day)
    throw new Refused("invalid");
  if (year < 2000 || year > 2100) throw new Refused("invalid");
  return value;
}

function idOf(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" || !/^[\w-]{1,64}$/.test(value)) throw new Refused("invalid");
  return value;
}

async function roomIn(env: Env, space: BoardSpace, value: unknown) {
  const id = idOf(value);
  if (id === null) return null;
  const row = await env.DB.prepare("SELECT id,name FROM rooms WHERE id=? AND owner_id=?")
    .bind(id, space.id)
    .first<{ id: string; name: string }>();
  if (!row) throw new Refused("invalid");
  return row;
}

async function assigneeIn(env: Env, space: BoardSpace, value: unknown) {
  const id = idOf(value);
  if (id === null) return null;
  const row = await env.DB.prepare(
    "SELECT p.id AS id, p.name AS name FROM participants p JOIN rooms r ON r.id=p.room_id" +
      " WHERE p.id=? AND r.owner_id=? AND p.revoked=0",
  )
    .bind(id, space.id)
    .first<{ id: string; name: string }>();
  if (!row) throw new Refused("invalid");
  return row;
}

/** 현황판 한 장: 업무·방별 비서 연결·미답변 질문·최근 비서 보고를 한 번의 배치로 모은다. */
export async function readBoard(env: Env, space: BoardSpace) {
  const db = env.DB;
  const now = nowSeconds();
  const cutoff = retentionCutoff(space.retentionDays, now);
  const [, rooms, seats, reports, items, office] = await db.batch([
    space.guard,
    db.prepare(
      "SELECT r.id AS room_id,r.name AS room_name," +
        " (SELECT COUNT(*) FROM question_targets t JOIN messages m ON m.id=t.question_id" +
        "   WHERE m.room_id=r.id AND t.reply_id IS NULL AND m.created_at>?2) AS unanswered" +
        " FROM rooms r WHERE r.owner_id=?1 ORDER BY r.created_at,r.id",
    ).bind(space.id, cutoff),
    db.prepare(
      "SELECT p.room_id,p.id AS participant_id,p.name,p.kind,p.ai_type,p.delivery," +
        " COALESCE(p.interval_minutes,10) AS interval_minutes,p.last_read_at,p.last_read_at AS last_seen_at" +
        " FROM participants p JOIN rooms r ON r.id=p.room_id" +
        " WHERE r.owner_id=? AND p.kind='assistant' AND p.revoked=0 AND p.is_owner=0" +
        " ORDER BY p.room_id,p.created_at,p.rowid LIMIT 600",
    ).bind(space.id),
    db.prepare(
      "SELECT m.id AS message_id,m.room_id,r.name AS room_name," +
        " COALESCE(a.name,p.name) AS sender,COALESCE(a.kind,p.kind) AS sender_kind," +
        " COALESCE(a.ai_type,p.ai_type) AS ai_type,substr(m.body,1,600) AS excerpt,m.created_at," +
        " (SELECT COUNT(*) FROM messages x WHERE x.room_id=m.room_id AND x.reply_to=m.id) AS reply_count," +
        " (SELECT COUNT(*) FROM question_targets t WHERE t.question_id=m.id AND t.reply_id IS NOT NULL) AS answered_count" +
        " FROM messages m JOIN rooms r ON r.id=m.room_id JOIN participants p ON p.id=m.participant_id" +
        " LEFT JOIN participants a ON a.id=m.relayed_for" +
        " WHERE r.owner_id=? AND COALESCE(a.kind,p.kind)='assistant' AND m.created_at>?" +
        " ORDER BY m.id DESC LIMIT 6",
    ).bind(space.id, cutoff),
    db.prepare(
      "SELECT " + ITEM_COLUMNS + " FROM board_items b" +
        " LEFT JOIN rooms r ON r.id=b.room_id AND r.owner_id=b.space_id" +
        " WHERE b.space_id=? ORDER BY b.updated_at DESC,b.id DESC LIMIT " + BOARD_ITEM_LIMIT,
    ).bind(space.id),
    // 오피스 맵: 참가자별 마지막으로 열람한 시각과 마지막으로 올린 글 한 줄(보존 기간 안의 글만).
    db.prepare(
      "SELECT p.id AS participant_id,p.room_id,r.name AS room_name,p.name,p.kind,p.ai_type," +
        " p.last_read_at AS last_seen_at,p.status,p.status_task,p.status_at," +
        " (SELECT substr(m.body,1,160) FROM messages m WHERE m.participant_id=p.id AND m.created_at>?2" +
        "   ORDER BY m.id DESC LIMIT 1) AS last_text," +
        " (SELECT m.created_at FROM messages m WHERE m.participant_id=p.id AND m.created_at>?2" +
        "   ORDER BY m.id DESC LIMIT 1) AS last_text_at" +
        " FROM participants p JOIN rooms r ON r.id=p.room_id" +
        " WHERE r.owner_id=?1 AND p.revoked=0 AND p.is_owner=0 ORDER BY p.room_id,p.created_at,p.rowid LIMIT " + OFFICE_LIMIT,
    ).bind(space.id, cutoff),
  ]);
  const roomRows = rooms.results as unknown as { room_id: string; room_name: string; unanswered: number }[];
  const seatRows = seats.results as unknown as {
    room_id: string;
    participant_id: string;
    name: string;
    kind: string;
    ai_type: string | null;
    delivery: string;
    interval_minutes: number;
    last_read_at: number | null;
    last_seen_at: number | null;
  }[];
  const itemRows = items.results as unknown as BoardItem[];
  const counts: Record<BoardStatus | "total", number> = { todo: 0, doing: 0, review: 0, done: 0, total: itemRows.length };
  for (const item of itemRows) if (item.status in counts) counts[item.status] += 1;
  const action = { pending: 0, done: 0, passed: 0 };
  for (const item of itemRows) if (item.action_state) action[item.action_state] += 1;
  return json({
    items: itemRows,
    counts,
    action,
    rooms: roomRows.map((room) => ({
      ...room,
      assistants: seatRows.filter((seat) => seat.room_id === room.room_id),
    })),
    reports: reports.results,
    office: office.results,
    limits: { items: BOARD_ITEM_LIMIT, title_chars: BOARD_TITLE_CHARS, note_chars: BOARD_NOTE_CHARS, url_chars: BOARD_URL_CHARS, tag_chars: BOARD_TAG_CHARS },
    now,
  });
}

export async function createBoardItem(env: Env, space: BoardSpace, body: Body) {
  const db = env.DB;
  const now = nowSeconds();
  const title = lineText(body.title, BOARD_TITLE_CHARS);
  const status = statusOf(body.status, "todo");
  const note = noteText(body.note);
  const due = dateOf(body.due_date);
  const actionUrl = urlOf(body.action_url);
  const actionTags = tagsOf(body.action_tags);
  let actionState = actionStateOf(body.action_state);
  if (actionState === null && (actionUrl !== null || actionTags !== null)) actionState = "pending";
  const room = await roomIn(env, space, body.room_id);
  const assignee = await assigneeIn(env, space, body.assignee_id);
  let source: number | null = null;
  if (body.source_message_id !== undefined && body.source_message_id !== null && body.source_message_id !== "") {
    const raw = typeof body.source_message_id === "number" ? body.source_message_id : Number(body.source_message_id);
    if (!Number.isSafeInteger(raw) || raw < 1) throw new Refused("invalid");
    if (!room) throw new Refused("invalid");
    const hit = await db.prepare("SELECT 1 FROM messages WHERE id=? AND room_id=?").bind(raw, room.id).first();
    if (!hit) throw new Refused("invalid");
    source = raw;
  }
  const inserted = await db.batch([
    space.guard,
    db.prepare(
      "INSERT INTO board_items(space_id,room_id,room_name,title,status,assignee_id,assignee_name,due_date,note," +
        " source_message_id,created_at,updated_at,action_url,action_tags,action_state)" +
        " SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?11,?12,?13,?14" +
        " WHERE (SELECT COUNT(*) FROM board_items WHERE space_id=?1)<" + BOARD_ITEM_LIMIT +
        " RETURNING " + ITEM_RETURNING,
    ).bind(
      space.id,
      room?.id ?? null,
      room?.name ?? null,
      title,
      status,
      assignee?.id ?? null,
      assignee?.name ?? null,
      due,
      note,
      source,
      now,
      actionUrl,
      actionTags,
      actionState,
    ),
  ]).catch((e) => {
    throw refusal(e) ?? e;
  });
  const row = inserted.at(-1)!.results[0];
  if (!row) return json({ error: "board_full", limit: BOARD_ITEM_LIMIT }, 409);
  return json({ item: row });
}

export async function updateBoardItem(env: Env, space: BoardSpace, itemId: number, body: Body) {
  const db = env.DB;
  const changes: string[] = [];
  const values: (string | number | null)[] = [];
  const push = (column: string, value: string | number | null) => {
    changes.push(column + "=?");
    values.push(value);
  };
  if (body.title !== undefined) push("title", lineText(body.title, BOARD_TITLE_CHARS));
  if (body.status !== undefined) push("status", statusOf(body.status));
  if (body.note !== undefined) push("note", noteText(body.note));
  if (body.due_date !== undefined) push("due_date", dateOf(body.due_date));
  const url = body.action_url !== undefined ? urlOf(body.action_url) : undefined;
  const tags = body.action_tags !== undefined ? tagsOf(body.action_tags) : undefined;
  if (url !== undefined) push("action_url", url);
  if (tags !== undefined) push("action_tags", tags);
  if (body.action_state !== undefined) push("action_state", actionStateOf(body.action_state));
  // Adding a link or tags to a plain task puts it in the queue, like create does. An existing state (done/passed)
  // is kept, and an explicit action_state in the same request wins.
  else if ((url ?? null) !== null || (tags ?? null) !== null) changes.push("action_state=COALESCE(action_state,'pending')");
  if (body.room_id !== undefined) {
    const room = await roomIn(env, space, body.room_id);
    push("room_id", room?.id ?? null);
    push("room_name", room?.name ?? null);
  }
  if (body.assignee_id !== undefined) {
    const assignee = await assigneeIn(env, space, body.assignee_id);
    push("assignee_id", assignee?.id ?? null);
    push("assignee_name", assignee?.name ?? null);
  }
  if (!changes.length) throw new Refused("invalid");
  push("updated_at", nowSeconds());
  const updated = await db.batch([
    space.guard,
    db.prepare(
      "UPDATE board_items SET " + changes.join(",") + " WHERE id=? AND space_id=?" +
        " RETURNING " + ITEM_RETURNING,
    ).bind(...values, itemId, space.id),
  ]).catch((e) => {
    throw refusal(e) ?? e;
  });
  const row = updated.at(-1)!.results[0];
  if (!row) throw new Refused("not_found");
  return json({ item: row });
}

export async function deleteBoardItem(env: Env, space: BoardSpace, itemId: number) {
  const deleted = await env.DB.batch([
    space.guard,
    env.DB.prepare("DELETE FROM board_items WHERE id=? AND space_id=? RETURNING id").bind(itemId, space.id),
  ]).catch((e) => {
    throw refusal(e) ?? e;
  });
  if (!deleted.at(-1)!.results.length) throw new Refused("not_found");
  return json({ deleted: true });
}

export function boardItemId(raw: string): number {
  if (!/^[1-9]\d{0,15}$/.test(raw)) throw new Refused("not_found");
  return Number(raw);
}

/**
 * MCP read_board: a read-only view of the board items tied to the participant's own room.
 * The full board (space-wide items, other rooms, seats, reports) stays space-owner-only. A participant key is bound
 * to one room, so only items whose room_id is that room are returned, and only fields a room member could already
 * infer from the room itself (no assignee ids, no other rooms). The read is charged like any other participant read.
 */
export async function readRoomBoard(env: Env, who: Participant) {
  if (!who.space_id) return { room: { name: who.room_name }, items: [], counts: { todo: 0, doing: 0, review: 0, done: 0, total: 0 } };
  const db = env.DB;
  const now = nowSeconds();
  // The read is charged before the board is read, on purpose. Charging first is what meters the DB work: a caller
  // that is over its limit is refused here and never reaches the board query. The final guard below can only fail if
  // the key was revoked, its epoch changed, the space closed or retention moved in the few milliseconds after
  // authentication, so a charge that ends in no data is bounded to one read per call by that same participant.
  await takeParticipantRead(db, who.id, now, who.space_id, spaceDailyWriteLimit(env.SPACE_DAILY_WRITE_LIMIT), 3);
  const [, , items] = await db.batch([
    requireSql(db, "forbidden",
      "EXISTS(SELECT 1 FROM participants p JOIN rooms r ON r.id=p.room_id JOIN spaces s ON s.id=r.owner_id" +
        " WHERE p.id=? AND p.is_owner=0 AND p.room_id=? AND p.key_hash=? AND p.key_epoch=? AND p.revoked=0 AND s.status='active')" +
        " AND " + EPOCH_NOT_LOWERED,
      who.id, who.room_id, who.key_hash, who.key_epoch, who.key_epoch),
    retentionGuard(db, who.space_id, who.retention_days, who.retention_rev),
    db.prepare(
      "SELECT id,title,status,assignee_name,due_date,note,source_message_id,updated_at FROM board_items" +
        " WHERE space_id=? AND room_id=? ORDER BY updated_at DESC,id DESC LIMIT " + BOARD_ITEM_LIMIT,
    ).bind(who.space_id, who.room_id),
  ]).catch(e => { throw refusal(e) ?? e; });
  const rows = items.results as unknown as Pick<BoardItem,
    "id" | "title" | "status" | "assignee_name" | "due_date" | "note" | "source_message_id" | "updated_at">[];
  const counts: Record<BoardStatus | "total", number> = { todo: 0, doing: 0, review: 0, done: 0, total: rows.length };
  for (const item of rows) if (item.status in counts) counts[item.status] += 1;
  return { room: { name: who.room_name }, items: rows, counts };
}
