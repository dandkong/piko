export const ASSISTANT_NAME_LIMIT = 40;
export const ASSISTANT_DESCRIPTION_LIMIT = 500;
export const ASSISTANT_INSTRUCTIONS_LIMIT = 16_000;

export const ASSISTANT_AVATARS = [
  "owl-01", "owl-02", "owl-03", "owl-04", "owl-05", "owl-06",
  "owl-07", "owl-08", "owl-09", "owl-10", "owl-11", "owl-12",
] as const;
export type AssistantAvatarId = typeof ASSISTANT_AVATARS[number];
// Assistant identity is separate from the application brand and the runtime conversation ID.
export const MAIN_ASSISTANT = { id: "piko", name: "Piko", avatarId: "owl-01" } as const satisfies {
  id: string; name: string; avatarId: AssistantAvatarId;
};
export const DEFAULT_ASSISTANT_AVATAR: AssistantAvatarId = "owl-01";
export function isAssistantAvatarId(value: unknown): value is AssistantAvatarId {
  return typeof value === "string" && (ASSISTANT_AVATARS as readonly string[]).includes(value);
}

// Navigation and global notices distinguish assistant IDs from side-chat IDs.
export const assistantKey = (id: string) => `assistant:${id}`;
export const assistantId = (key?: string) => key?.startsWith("assistant:") ? key.slice(10) : undefined;

export type AssistantSummary = { id: string; name: string; description: string; avatarId?: AssistantAvatarId };
export type AssistantDraft = { name: string; description: string; instructions: string; avatarId?: AssistantAvatarId };
export type AssistantDetail = AssistantSummary & { instructions: string; telegramBotBound?: boolean; telegramBotUsername?: string; taskCount?: number };
export type AssistantListItem = AssistantSummary & { busy: boolean };
