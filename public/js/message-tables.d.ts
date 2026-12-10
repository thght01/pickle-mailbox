export const MESSAGE_CLAMP_LINES: 4;
export function isLongMessage(text: unknown): boolean;
export function isNumericCell(value: unknown): boolean;
export type MessageTextBlock = { kind: "text"; text: string };
export type MessageTableBlock = { kind: "table"; header: string[]; rows: string[][] };
export function splitMessageBlocks(text: unknown): (MessageTextBlock | MessageTableBlock)[];
export function findTables(text: unknown): MessageTableBlock[];
