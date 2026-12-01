export type OfficeView = { s: number; x: number; y: number };
export type OfficeWorld = { w: number; h: number; left?: number; top?: number };
export const OFFICE_MIN_SCALE: number;
export const OFFICE_MAX_SCALE: number;
export const OFFICE_VIEW_RESET: Readonly<OfficeView>;
export function clampView(view: OfficeView, width: number, height: number, world?: OfficeWorld | null): OfficeView;
export function zoomAt(view: OfficeView, factor: number, px: number, py: number, width: number, height: number, world?: OfficeWorld | null): OfficeView;
export function panBy(view: OfficeView, dx: number, dy: number, width: number, height: number, world?: OfficeWorld | null): OfficeView;
export function chipFocusNext(focus: string | null, id: string): string | null;
