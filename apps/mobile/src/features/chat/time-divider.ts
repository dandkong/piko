import type { Message } from "../../../../../shared/chat";

/** Messenger-style separators: a timestamp between bubbles when the conversation resumes. */
const GAP_MS = 10 * 60_000;

const startOfDay = (timestamp: number) => {
  const date = new Date(timestamp);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
};

/** Show a divider for the first timestamp, a different day, or a pause of ten minutes. */
function shouldShowTimestamp(previous: number | undefined, current: number | undefined): boolean {
  if (!current || current <= 0) return false;
  if (!previous || previous <= 0) return true;
  if (startOfDay(previous) !== startOfDay(current)) return true;
  return current - previous >= GAP_MS;
}

function dividerTime(message: Message | undefined): number | undefined {
  if (!message || message.createdAt <= 0) return undefined;
  // Both local input placeholders and server inbox rows have transient input IDs.
  if (message.role === "user" && message.id.startsWith("input-")) return undefined;
  return message.createdAt;
}

export function messageDividerTimestamp(messages: readonly Message[], index: number): number | undefined {
  const current = dividerTime(messages[index]);
  if (current === undefined) return undefined;
  for (let previous = index - 1; previous >= 0; previous--) {
    const timestamp = dividerTime(messages[previous]);
    if (timestamp !== undefined) return shouldShowTimestamp(timestamp, current) ? current : undefined;
  }
  return current;
}

/** Time only for today, date plus time otherwise, in the selected UI language. */
export function formatTimestamp(timestamp: number, now = Date.now(), locale = "zh-CN"): string {
  const date = new Date(timestamp);
  const time = date.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  if (startOfDay(now) !== startOfDay(timestamp)) {
    const day = date.toLocaleDateString(locale, { month: "short", day: "numeric" });
    return `${day} ${time}`;
  }
  return time;
}
