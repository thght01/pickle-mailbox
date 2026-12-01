export type OfficeSeat = {
  id: string;
  kind: "desk" | "round" | "lounge";
  x: number;
  y: number;
  bubble: "up" | "down" | "left" | "right";
};
export type OfficeWorldBox = { w: number; h: number; left: number; top: number };
export const OFFICE_ASPECT: string;
export const OFFICE_BG_URL: string;
export const OFFICE_SEATS: readonly OfficeSeat[];
export const OFFICE_TABLES: readonly { id: string; x: number; y: number }[];
export const OFFICE_KEEP_CLEAR: Readonly<{ x1: number; y1: number; x2: number; y2: number }>;
export const OFFICE_BUBBLE: Readonly<{
  maxWidthPx: number;
  heightPx: number;
  gapPx: number;
  seatWidthPct: number;
  seatHeightPx: number;
}>;
export const OFFICE_STAGE: Readonly<{ width: number; height: number }>;
export const OFFICE_FOCUS_X: number;
export const OFFICE_SEAT_SPAN: Readonly<{ left: number; right: number }>;
export function officeNameKey(person: { name?: string | null; participant_id?: string | null } | null | undefined): string;
export function officeRecency(person: { last_seen_at?: number | string | null; last_text_at?: number | string | null } | null | undefined): number;
export function officeBubbleText(parts: {
  label: string;
  status?: string | null;
  statusTask?: string | null;
  chatty: boolean;
  excerpt: string;
}): string;
export function officeUniqueByName<T extends { name?: string | null; participant_id?: string | null; last_seen_at?: number | string | null; last_text_at?: number | string | null }>(people: T[]): T[];
export function officeWorldBox(stageW: number, stageH: number, aspect?: number, focusX?: number): OfficeWorldBox;
export function officeSeatLabelBox(
  seat: OfficeSeat,
  name: string,
  stageW?: number,
  stageH?: number,
): { l: number; r: number; t: number; b: number };
export function officeSeatBodyBox(
  seat: OfficeSeat,
  stageW?: number,
  stageH?: number,
): { l: number; r: number; t: number; b: number };
export function officeSeatBox(
  seat: OfficeSeat,
  stageW?: number,
  stageH?: number,
): { l: number; r: number; t: number; b: number };
export function assignOfficeSeats<T extends { state: string }>(
  people: T[],
): { seated: (T & { seat: OfficeSeat })[]; extra: T[] };
export function emptyOfficeSeats<T extends { seat: OfficeSeat }>(seated: T[]): OfficeSeat[];
export type OfficeBubblePick = { seatId: string; bubble: "up" | "down" | "left" | "right" };
export function pickOfficeBubbles<T extends { state: string; seat: OfficeSeat }>(
  seated: T[],
  options?: {
    stageW?: number;
    stageH?: number;
    view?: { x: number; y: number; w: number; h: number } | null;
    max?: number;
  },
): OfficeBubblePick[];
