export type OfficeSeat = {
  id: string;
  kind: "desk" | "round" | "lounge";
  x: number;
  y: number;
  bubble: "up" | "down" | "left" | "right";
};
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
export function officeSeatBox(
  seat: OfficeSeat,
  stageW?: number,
  stageH?: number,
): { l: number; r: number; t: number; b: number };
export function assignOfficeSeats<T extends { state: string }>(
  people: T[],
): { seated: (T & { seat: OfficeSeat })[]; extra: T[] };
