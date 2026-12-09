export const ASSISTANT_NAME_LIMIT = 40;
export const ASSISTANT_DESCRIPTION_LIMIT = 500;
export const ASSISTANT_INSTRUCTIONS_LIMIT = 16_000;

export const ASSISTANT_EMOJIS = [
  "🤖", "🐳", "🏀", "🔬", "💻", "🛠️", "📦", "📡",
  "📚", "📝", "🧠", "🔍", "📊", "💡", "🎨", "🎵",
  "🎮", "🎬", "📷", "🗓️", "🌐", "🧭", "🚀", "⚡",
  "🏠", "🌱", "🍳", "💰", "🐱", "🦊", "🐧", "✨",
  "🖥️", "🗄️", "🔧", "⚙️", "🔌", "🔒", "🧰", "🛰️",
  "💬", "✉️", "📣", "🔔", "📞", "📬", "📎", "📋",
  "🧪", "🔭", "📖", "🧮", "📈", "🗂️", "🎓", "🗺️",
  "🎧", "🎞️", "🎙️", "🎹", "🎸", "🎭", "🖌️", "🎤",
  "🏓", "🏈", "🥊", "🎾", "🏆", "🎯", "🚲", "🏃",
  "🐶", "🐻", "🦉", "🐙", "🐝", "☕", "🌙", "🔥",
] as const;

// Navigation and global notices distinguish assistant IDs from side-chat IDs.
export const assistantKey = (id: string) => `assistant:${id}`;
export const assistantId = (key?: string) => key?.startsWith("assistant:") ? key.slice(10) : undefined;

export type AssistantSummary = { id: string; name: string; description: string; emoji?: string };
export type AssistantDraft = { name: string; description: string; instructions: string; emoji?: string };
export type AssistantDetail = AssistantSummary & { instructions: string; telegramBotBound?: boolean; telegramBotUsername?: string };
export type AssistantListItem = AssistantSummary & { busy: boolean };
