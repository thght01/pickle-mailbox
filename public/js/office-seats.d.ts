export type OfficeSeat = { id: string; kind: "desk" | "round" | "lounge"; side: "r" | "l" | "t"; x: number; y: number };
export const OFFICE_ASPECT: string;
export const OFFICE_BG_URL: string;
export const OFFICE_SEATS: readonly OfficeSeat[];
export const OFFICE_TABLES: readonly { id: string; x: number; y: number }[];
export function assignOfficeSeats<T extends { state: string }>(
  people: T[],
): { seated: (T & { seat: OfficeSeat })[]; extra: T[] };
