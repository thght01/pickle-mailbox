export type OfficeView = { s: number; x: number; y: number };
export const OFFICE_MIN_SCALE: number;
export const OFFICE_MAX_SCALE: number;
export const OFFICE_VIEW_RESET: Readonly<OfficeView>;
export function clampView(view: OfficeView, width: number, height: number): OfficeView;
export function zoomAt(view: OfficeView, factor: number, px: number, py: number, width: number, height: number): OfficeView;
export function panBy(view: OfficeView, dx: number, dy: number, width: number, height: number): OfficeView;
export function chipFocusNext(focus: string | null, id: string): string | null;
