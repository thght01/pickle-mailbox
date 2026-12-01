export type OfficeCharacterPalette = { body: string; head: string; dark: string };
export const OFFICE_CHARACTER_IDS: readonly string[];
export function officeCharacterId(person: { name?: string | null } | null, kindId?: string): string;
export function officeCharacterSvg(id: string, options?: { idle?: boolean }): string;
