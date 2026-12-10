// 메시지 본문 해석 — DOM을 모르는 순수 함수만 둔다(테스트에서 그대로 불러 쓴다).
// 긴 글 접힘 기준과, 본문 안의 마크다운 파이프 표 찾기를 담당한다.

/** 긴 글 접힘 후보: 4줄을 넘길 만한 길이(3줄 초과 또는 70자 초과).
 *  실제로 4줄을 넘는지는 화면 폭에 달렸으므로, 그린 뒤 scrollHeight로 한 번 더 확인한다
 *  (넓은 데스크톱에서 4줄 안에 들어가는 글에는 '더보기'가 붙지 않는다). */
export const MESSAGE_CLAMP_LINES = 4;

export function isLongMessage(text) {
  if (typeof text !== "string") return false;
  const lines = text.split("\n").length;
  return lines > 3 || [...text].length > 70;
}

/* 숫자만 있는 칸은 오른쪽 정렬 + 고정폭 숫자(tabular-nums)로 자리 수를 맞춘다. */
const NUMERIC_CELL = /^[-+]?[\s\d,.]+%?$/;
const TABLE_SEPARATOR = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)+\|?\s*$/;

export function isNumericCell(value) {
  return NUMERIC_CELL.test(String(value ?? "").trim());
}

function splitTableCells(line) {
  let body = line.trim();
  if (body.startsWith("|")) body = body.slice(1);
  if (body.endsWith("|")) body = body.slice(0, -1);
  return body.split("|").map((cell) => cell.trim());
}

function tableRowCells(line) {
  if (typeof line !== "string" || !line.includes("|")) return null;
  const cells = splitTableCells(line);
  return cells.length >= 2 ? cells : null;
}

/** 본문을 '일반 글'과 '표' 블록으로 나눈다(머리줄 + |---| 구분줄 + 본문 줄).
 *  표가 아니면 글 한 덩어리만 돌려주므로, 부르는 쪽은 그대로 그리면 된다. */
export function splitMessageBlocks(text) {
  const lines = String(text ?? "").split("\n");
  const blocks = [];
  let plain = [];
  const flushPlain = () => {
    if (!plain.length) return;
    blocks.push({ kind: "text", text: plain.join("\n") });
    plain = [];
  };
  let i = 0;
  while (i < lines.length) {
    const header = tableRowCells(lines[i]);
    const separator = lines[i + 1] ?? "";
    if (header && separator.includes("|") && TABLE_SEPARATOR.test(separator)) {
      const rows = [];
      let j = i + 2;
      while (j < lines.length) {
        const row = tableRowCells(lines[j]);
        if (!row) break;
        rows.push(row);
        j += 1;
      }
      flushPlain();
      blocks.push({ kind: "table", header, rows });
      i = j;
      continue;
    }
    plain.push(lines[i]);
    i += 1;
  }
  flushPlain();
  return blocks;
}

/** 표 블록만 골라낸다(테스트·검사용). */
export function findTables(text) {
  return splitMessageBlocks(text).filter((block) => block.kind === "table");
}
