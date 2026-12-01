export type OfficeSeat = { id: string; kind: "desk" | "round" | "lounge"; x: number; y: number };
export const OFFICE_ASPECT: string;
export const OFFICE_BG_URL: string;
export const OFFICE_SEATS: readonly OfficeSeat[];
export const OFFICE_TABLES: readonly { id: string; x: number; y: number }[];
export const OFFICE_KEEP_CLEAR: Readonly<{ x1: number; y1: number; x2: number; y2: number }>;
export const OFFICE_SEAT_BOX: Readonly<{ left: number; right: number; up: number; down: number }>;
export function assignOfficeSeats<T extends { state: string }>(
  people: T[],
): { seated: (T & { seat: OfficeSeat })[]; extra: T[] };
