export type MessageBlock = { kind: "text"; text: string } | MessageTable;
export type MessageTable = { kind: "table"; header: string[]; rows: string[][] };
export function replyPreview(message: { id: number; text?: string | null; image?: boolean }): string;
export function isNumericCell(value: unknown): boolean;
export function splitMessageBlocks(text: unknown): MessageBlock[];
export function findTables(text: unknown): MessageTable[];
