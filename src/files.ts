import { dayCount } from "./budget";
import { ImageLimit, imageDigest } from "./images";
import { Refused } from "./policy";

// File attachments: pdf, png, zip, txt. D1 rows are limited, so the stored size stays at 1,000,000 bytes.
export const MAX_FILE_BYTES = 1_000_000;
export const DEFAULT_FILE_BYTES = 1_000_000;
export const FILE_SPACE_BYTES = 20_000_000;
export const FILE_SITE_BYTES = 300_000_000;
export const FILE_SPACE_DAILY = 10;
export const FILE_SITE_DAILY = 150;
export const FILE_PARTICIPANT_MINUTE = 2;
export const FILE_WRITE_RESERVE = 40;
const MAX_NAME = 100;

export type FileMime = "application/pdf" | "image/png" | "application/zip" | "text/plain";
export type FileData = { mime: FileMime; name: string; data: Uint8Array };

const EXTENSION: Record<FileMime, string> = {
  "application/pdf": "pdf", "image/png": "png", "application/zip": "zip", "text/plain": "txt",
};

const scopes = {
  site_storage: "우편함의 파일 저장 한도에 도달했습니다.",
  space_storage: "이 공간의 파일 저장 한도에 도달했습니다.",
  site_daily: "오늘 우편함의 파일 올리기 한도에 도달했습니다. UTC 자정(한국 시각 오전 9시) 이후 다시 시도해 주세요.",
  space_daily: "오늘 이 공간의 파일 올리기 한도에 도달했습니다. UTC 자정(한국 시각 오전 9시) 이후 다시 시도해 주세요.",
  participant_minute: "파일을 너무 자주 올렸습니다. 잠시 뒤 다시 시도해 주세요.",
} as const;
type Scope = keyof typeof scopes;

export class FileLimit extends ImageLimit {
  readonly file = true;
  constructor(scope: Scope, now = Math.floor(Date.now() / 1000)) {
    super(scope, now);
  }
  get messageForUser(): any { return scopes[this.scope as Scope]; }
}

export function fileLimit(error: unknown): FileLimit | undefined {
  const scope = /CHECK constraint failed: file_(\w+)/.exec(String(error))?.[1];
  if (scope && Object.hasOwn(scopes, scope)) return new FileLimit(scope as Scope);
}

export const fileUploadsOn = (value: string | undefined) => value === "on";
export interface FileSettings {
  FILE_MAX_BYTES?: string;
  FILE_SPACE_DAILY?: string;
  FILE_SITE_DAILY?: string;
  FILE_SPACE_BYTES?: string;
  FILE_SITE_BYTES?: string;
}

function limit(setting: string | undefined, fallback: number, maximum: number) {
  if (!setting?.trim() || !/^\d+$/.test(setting.trim())) return fallback;
  return Math.max(1, Math.min(Number(setting), maximum));
}

export function fileUsageLimits(env: FileSettings) {
  return {
    file_max_bytes: limit(env.FILE_MAX_BYTES, DEFAULT_FILE_BYTES, MAX_FILE_BYTES),
    files_per_day: limit(env.FILE_SPACE_DAILY, FILE_SPACE_DAILY, 500),
    site_files_per_day: limit(env.FILE_SITE_DAILY, FILE_SITE_DAILY, 5_000),
    file_storage_bytes: limit(env.FILE_SPACE_BYTES, FILE_SPACE_BYTES, 300_000_000),
    site_file_storage_bytes: limit(env.FILE_SITE_BYTES, FILE_SITE_BYTES, 1_000_000_000),
  };
}

/** Decode a header value; a malformed escape is a refusal, never a crash. */
export function decodedFilename(value: string | null): string {
  if (value === null) return "";
  try { return decodeURIComponent(value); }
  catch { throw new Refused("file_invalid"); }
}

/** Keeps a display name only: no path, control, bidi or invisible characters, a bounded length, and an
 * extension forced to match the verified content type. */
export function sanitizeFilename(raw: string, mime: FileMime): string {
  const ext = EXTENSION[mime];
  let name = raw.normalize("NFC")
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "")
    .split(/[\\/]/).pop()!
    .replace(/[<>:"|?*\u0000]/g, "_")
    .trim();
  name = name.replace(/^\.+/, "").replace(/[. ]+$/, "");
  const dot = name.lastIndexOf(".");
  const base = (dot > 0 ? name.slice(0, dot) : name).replace(/\.+/g, ".").trim();
  const stem = Array.from(base || "file").slice(0, MAX_NAME - ext.length - 1).join("");
  return stem + "." + ext;
}

const startsWith = (data: Uint8Array, bytes: number[]) => bytes.every((b, i) => data[i] === b);

function validText(data: Uint8Array) {
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data); }
  catch { return false; }
  return !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text);
}

/** Only the four allowed types, and the bytes must really be that type. The declared content-type decides
 * which check runs; a mismatch is refused. */
export function inspectFile(contentType: string | null | undefined, rawName: string, data: Uint8Array, maximum = MAX_FILE_BYTES): FileData {
  const declared = (contentType ?? "").split(";")[0].trim().toLowerCase();
  const alias: Record<string, FileMime> = {
    "application/pdf": "application/pdf", "image/png": "image/png", "application/zip": "application/zip",
    "application/x-zip-compressed": "application/zip", "text/plain": "text/plain",
  };
  const mime = alias[declared];
  if (!mime) throw new Refused("file_unsupported");
  if (data.length < 1) throw new Refused("file_invalid");
  if (data.length > maximum) throw new Refused("file_too_large");
  const ok = mime === "application/pdf" ? startsWith(data, [0x25, 0x50, 0x44, 0x46, 0x2d])
    : mime === "image/png" ? startsWith(data, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    : mime === "application/zip" ? startsWith(data, [0x50, 0x4b, 3, 4]) || startsWith(data, [0x50, 0x4b, 5, 6])
    : validText(data);
  if (!ok) throw new Refused("file_invalid");
  return { mime, name: sanitizeFilename(rawName, mime), data };
}

export async function readFileInput(request: Request, max: number): Promise<Uint8Array> {
  const declared = Number(request.headers.get("content-length"));
  if (declared > max) throw new Refused("file_too_large");
  const reader = request.body?.getReader();
  if (!reader) throw new Refused("file_invalid");
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > max) {
        void reader.cancel().catch(() => {});
        throw new Refused("file_too_large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const all = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { all.set(chunk, offset); offset += chunk.length; }
  return all;
}

const storage = "(SELECT COALESCE(SUM(bytes),0) FROM file_storage WHERE owner_id=?)";

export function fileBudget(db: D1Database, owner: string, participant: string, bytes: number, now: number, limits: ReturnType<typeof fileUsageLimits>) {
  const day = now - now % 86400;
  const window = now - now % 60;
  const require = (scope: Scope, condition: string, ...values: (number | string)[]) =>
    db.prepare("INSERT INTO file_assertion(failure) SELECT '" + scope + "' WHERE NOT (" + condition + ")").bind(...values);
  const hit = (bucket: string, subject: string, start: number) => db.prepare(
    "INSERT INTO rate_hits(bucket,subject,window_start,count) SELECT ?,?,?,1 WHERE changes()=1" +
    " ON CONFLICT(bucket,subject,window_start) DO UPDATE SET count=count+1",
  ).bind(bucket, subject, start);
  return {
    checks: [
      require("space_storage", storage + "+?<=?", owner, bytes, limits.file_storage_bytes),
      require("site_storage", storage + "+?<=?", "", bytes, limits.site_file_storage_bytes),
      require("space_daily", dayCount + "<?", "file_space_day", owner, day, limits.files_per_day),
      require("site_daily", dayCount + "<?", "file_site_day", "all", day, limits.site_files_per_day),
      require("participant_minute", dayCount + "<?", "file_upload", participant, window, FILE_PARTICIPANT_MINUTE),
    ],
    hits: [hit("file_space_day", owner, day), hit("file_site_day", "all", day), hit("file_upload", participant, window)],
  };
}

export const fileDigest = imageDigest;

export function saveFile(db: D1Database, room: string, owner: string, file: FileData, sha: string, now: number) {
  return db.prepare(
    "INSERT INTO message_files(message_id,room_id,owner_id,filename,mime,bytes,sha256,data,created_at)" +
    " SELECT last_insert_rowid(),?,?,?,?,?,?,unhex(?),? WHERE changes()=1",
  ).bind(room, owner, file.name, file.mime, file.data.length, sha, file.data.toHex(), now);
}

export const FILE_SUMMARY_SQL = "f.filename AS file_name,f.mime AS file_mime,f.bytes AS file_bytes";
type FileColumns = { file_name: string | null; file_mime: string | null; file_bytes: number | null };

export function attachFileSummary<T extends FileColumns>(row: T) {
  const { file_name, file_mime, file_bytes, ...fields } = row;
  return { ...fields, ...(file_name ? { file: { name: file_name, mime: file_mime!, bytes: file_bytes! } } : {}) };
}

/** The caller supplies the same guards as an image download (key, epoch, retention). Only a file in this
 * room, within retention, is returned; anything else is a plain not_found. */
export async function loadFile(db: D1Database, guards: D1PreparedStatement[], room: string, id: number, cutoff: number) {
  const results = await db.batch([...guards, db.prepare(
    "SELECT hex(f.data) AS data,f.mime,f.bytes,f.filename FROM message_files f JOIN messages m ON m.id=f.message_id" +
    " WHERE f.message_id=? AND f.room_id=? AND m.room_id=? AND m.created_at>?",
  ).bind(id, room, room, cutoff)]);
  const row = results.at(-1)?.results[0] as { mime: string; data: string; bytes: number; filename: string } | undefined;
  if (!row) throw new Refused("not_found");
  const ascii = row.filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\%]/g, "_");
  return new Response(Uint8Array.fromHex(row.data), { headers: {
    "content-type": row.mime,
    "content-length": String(row.bytes),
    "cache-control": "private, no-store",
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox",
    "content-disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(row.filename)}`,
    "referrer-policy": "no-referrer",
    "x-robots-tag": "noindex, nofollow, noarchive",
  } });
}

export const fileUsageSql = "COALESCE((SELECT bytes FROM file_storage WHERE owner_id=?),0) AS file_storage_bytes";
