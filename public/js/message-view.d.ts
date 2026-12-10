// 말풍선 채팅 보기(v2.8.5) — public/js/message-view.js 의 타입 선언.
export type MessageView = "card" | "bubble";

export const MESSAGE_VIEW_STORAGE_KEY: string;
export const MESSAGE_VIEW_CARD: "card";
export const MESSAGE_VIEW_BUBBLE: "bubble";
export const MESSAGE_VIEWS: readonly MessageView[];
export const DEFAULT_MESSAGE_VIEW: MessageView;

export function normalizeMessageView(value: unknown): MessageView;
export function readMessageView(storage: Pick<Storage, "getItem"> | null | undefined): MessageView;
export function writeMessageView(
  storage: Pick<Storage, "setItem"> | null | undefined,
  view: unknown,
): MessageView;
export function toggleMessageView(view: unknown): MessageView;
export function messageViewLabel(view: unknown): string;
