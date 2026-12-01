import { env } from "cloudflare:test";
import { afterEach, expect, it, vi } from "vitest";
import worker, { newId, newKey, sha256hex } from "../src/app";
import { inspectFile, sanitizeFilename } from "../src/files";

const db = env.DB;
const bindings = { ...env, SOURCE_HASH_KEY: "file-fixture-only", KEY_EPOCH: "0" };
afterEach(() => vi.restoreAllMocks());
const bytes = (s: string | number[]) => typeof s === "string" ? new TextEncoder().encode(s) : Uint8Array.from(s);
const PDF = bytes("%PDF-1.4\n%fixture\n");
const PNGB = bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const ZIP = bytes([0x50, 0x4b, 3, 4, 0, 0]);

async function fixture() {
  const space = newId(), room = newId(), owner = newKey("ams_");
  const first = { id: newId(), key: newKey("amk_") };
  const guest = { id: newId(), key: newKey("amk_") };
  const address = { id: newId(), key: newKey("amk_") };
  await db.batch([
    db.prepare("INSERT INTO spaces(id,key_hash,key_epoch,created_at,last_seen_at) VALUES(?,?,0,unixepoch(),unixepoch())")
      .bind(space, await sha256hex(owner)),
    db.prepare("INSERT INTO rooms(id,owner_id,name,created_at) VALUES(?,?,?,unixepoch())").bind(room, space, "합성 방"),
    db.prepare("INSERT INTO participants(id,room_id,kind,name,is_owner,key_hash,created_at,key_epoch) VALUES(?,?,'human','방장',1,?,unixepoch(),0)")
      .bind(newId(), room, await sha256hex(newKey("internal_"))),
    ...await Promise.all([first, guest, address].map(async (p, index) => db.prepare(
      "INSERT INTO participants(id,room_id,kind,name,key_hash,created_at,key_epoch,delivery) VALUES(?,?,?,?,?,unixepoch(),0,?)",
    ).bind(p.id, room, index === 1 ? "human" : "assistant", "테스트 " + index,
      await sha256hex(p.key), index === 2 ? "get" : "header"))),
  ]);
  return { space, room, owner, first, guest, address };
}

function call(
  route: string,
  { method = "GET", key, body, headers = {}, enabled = true, settings = {} }:
    { method?: string; key?: string; body?: BodyInit; headers?: Record<string, string>; enabled?: boolean; settings?: Record<string,string> } = {},
) {
  const auth = key?.startsWith("ams_") ? { authorization: "Bearer " + key } : key ? { "x-mailbox-key": key } : {};
  return worker.fetch(new Request("https://mailbox.example.test" + route, {
    method, body, headers: { ...auth, ...headers } as Record<string,string>,
  }), { ...bindings, ...settings, FILE_UPLOADS: enabled ? "on" : "off" });
}


const upload = (route: string, key: string, data: Uint8Array, type: string, name: string, extra: Record<string, string> = {}, enabled = true) =>
  call(route, { method: "POST", key, enabled, body: data.buffer as ArrayBuffer,
    headers: { "content-type": type, "x-mailbox-filename": encodeURIComponent(name), ...extra } });

it("validates type by content and sanitizes filenames", () => {
  expect(inspectFile("application/pdf", "a.pdf", PDF).mime).toBe("application/pdf");
  expect(inspectFile("image/png", "a.png", PNGB).mime).toBe("image/png");
  expect(inspectFile("application/zip", "a.zip", ZIP).mime).toBe("application/zip");
  expect(inspectFile("text/plain; charset=utf-8", "메모.txt", bytes("안녕\n")).name).toBe("메모.txt");
  expect(() => inspectFile("text/html", "a.html", bytes("<b>"))).toThrow("file_unsupported");
  expect(() => inspectFile("image/svg+xml", "a.svg", bytes("<svg/>"))).toThrow("file_unsupported");
  expect(() => inspectFile("application/pdf", "a.pdf", ZIP)).toThrow("file_invalid");
  expect(() => inspectFile("text/plain", "a.txt", bytes([65, 0, 66]))).toThrow("file_invalid");
  expect(() => inspectFile("text/plain", "a.txt", bytes([0xff, 0xfe, 0xfd]))).toThrow("file_invalid");
  expect(() => inspectFile("application/pdf", "a.pdf", new Uint8Array(0))).toThrow("file_invalid");
  expect(() => inspectFile("application/pdf", "a.pdf", PDF, 4)).toThrow("file_too_large");
  expect(sanitizeFilename("../../etc/passwd", "text/plain")).toBe("passwd.txt");
  expect(sanitizeFilename("C:\\x\\evil.exe", "application/pdf")).toBe("evil.pdf");
  expect(sanitizeFilename("a\u202etxt.exe\u0000.pdf", "application/pdf")).toBe("atxt.exe.pdf");
  expect(sanitizeFilename("", "application/zip")).toBe("file.zip");
  expect(sanitizeFilename(".hidden", "image/png")).toBe("hidden.png");
  expect(sanitizeFilename("가".repeat(300) + ".pdf", "application/pdf").length).toBeLessThanOrEqual(100);
});

it("uploads and downloads within the room only, with attachment headers", async () => {
  const f = await fixture(), outside = await fixture();
  const api = "/api/rooms/" + f.room;
  const res = await upload(api + "/files", f.first.key, PDF, "application/pdf", "../보고서 v1.pdf", { "x-mailbox-text": encodeURIComponent("첨부") });
  const body = await res.json<{ id?: number }>();
  expect(res.status, JSON.stringify(body)).toBe(200);
  const id = body.id!;
  const list = await (await call(api + "/messages?since=0", { key: f.owner })).json<{ messages: { id: number; text: string; file?: { name: string; mime: string; bytes: number } }[] }>();
  expect(list.messages[0]).toMatchObject({ id, text: "첨부", file: { name: "보고서 v1.pdf", mime: "application/pdf", bytes: PDF.length } });
  const down = await call(api + "/files/" + id, { key: f.guest.key });
  expect(down.status).toBe(200);
  expect(down.headers.get("content-disposition")).toMatch(/^attachment; filename="/);
  expect(down.headers.get("content-disposition")).toContain("filename*=UTF-8''" + encodeURIComponent("보고서 v1.pdf"));
  expect(down.headers.get("x-content-type-options")).toBe("nosniff");
  expect(down.headers.get("cache-control")).toBe("private, no-store");
  expect(down.headers.get("content-security-policy")).toContain("sandbox");
  expect(new Uint8Array(await down.arrayBuffer())).toEqual(PDF);
  expect((await call(api + "/files/" + id, { key: f.owner })).status).toBe(200);
  // no public access, no cross-room access, no key in URL
  expect((await call(api + "/files/" + id)).status).toBe(401);
  expect((await call(api + "/files/" + id, { key: outside.guest.key })).status).toBe(403);
  expect((await call(api + "/files/" + id + "?k=" + f.guest.key)).status).toBeGreaterThanOrEqual(400);
  expect((await call("/api/rooms/" + outside.room + "/files/" + id, { key: outside.owner })).status).toBe(404);
  // delete: owner only, and it is gone afterwards
  expect((await call(api + "/files/" + id, { method: "DELETE", key: f.guest.key })).status).toBe(403);
  expect((await call("/api/rooms/" + outside.room + "/files/" + id, { method: "DELETE", key: outside.owner })).status).toBe(404);
  expect((await call(api + "/files/" + id, { method: "DELETE", key: f.owner })).status).toBe(200);
  expect((await call(api + "/files/" + id, { key: f.guest.key })).status).toBe(404);
});

it("refuses disallowed, mismatched, oversize and disabled uploads", async () => {
  const f = await fixture();
  const api = "/api/rooms/" + f.room + "/files";
  expect((await upload(api, f.guest.key, bytes("<html>"), "text/html", "a.html")).status).toBe(415);
  expect((await upload(api, f.guest.key, bytes("MZ"), "application/pdf", "a.pdf")).status).toBe(400);
  expect((await upload(api, f.guest.key, PDF, "application/pdf", "a.pdf", {}, false)).status).toBe(503);
  const big = await upload(api, f.guest.key, PDF, "application/pdf", "a.pdf", {});
  expect(big.status).toBe(200);
  const over = await call(api, { method: "POST", key: f.owner, body: new Uint8Array(1_000_001).fill(0x41).buffer as ArrayBuffer,
    headers: { "content-type": "text/plain", "x-mailbox-filename": "big.txt" } });
  expect(over.status).toBe(413);
  expect((await call(api, { method: "POST", key: f.owner, body: PDF.buffer as ArrayBuffer,
    headers: { "content-type": "application/pdf", "x-mailbox-filename": "%E0%A4%A" } })).status).toBe(400);
  expect((await call(api, { method: "POST", body: PDF.buffer as ArrayBuffer, headers: { "content-type": "application/pdf" } })).status).toBe(401);
  const stored = await db.prepare("SELECT filename,mime FROM message_files WHERE room_id=?").bind(f.room).all();
  expect(stored.results).toHaveLength(1);
});

it("limits uploads per participant per minute and per space storage, and cleans up with the message", async () => {
  const f = await fixture();
  const api = "/api/rooms/" + f.room + "/files";
  expect((await upload(api, f.guest.key, bytes("a"), "text/plain", "1.txt")).status).toBe(200);
  expect((await upload(api, f.guest.key, bytes("b"), "text/plain", "2.txt")).status).toBe(200);
  const third = await upload(api, f.guest.key, bytes("c"), "text/plain", "3.txt");
  expect(third.status).toBe(429);
  const capped = await upload(api, f.owner, ZIP, "application/zip", "z.zip", {}, true);
  expect(capped.status).toBe(200);
  const usage = await db.prepare("SELECT bytes FROM file_storage WHERE owner_id=?").bind(f.space).first<{ bytes: number }>();
  expect(usage?.bytes).toBe(2 + ZIP.length);
  await db.prepare("DELETE FROM messages WHERE room_id=?").bind(f.room).run();
  expect(await db.prepare("SELECT count(*) AS n FROM message_files WHERE room_id=?").bind(f.room).first("n")).toBe(0);
  expect(await db.prepare("SELECT count(*) AS n FROM file_storage WHERE owner_id=?").bind(f.space).first("n")).toBe(0);
});

it("applies the space storage cap", async () => {
  const f = await fixture();
  const api = "/api/rooms/" + f.room + "/files";
  const tight = { FILE_SPACE_BYTES: "10" };
  const r = (data: Uint8Array, name: string) => call(api, { method: "POST", key: f.owner, settings: tight, body: data.buffer as ArrayBuffer,
    headers: { "content-type": "text/plain", "x-mailbox-filename": name } });
  expect((await r(bytes("123456"), "a.txt")).status).toBe(200);
  const second = await r(bytes("abcdef"), "b.txt");
  expect(second.status).toBe(429);
  expect((await second.json<{ scope?: string }>()).scope).toBe("space_storage");
});
