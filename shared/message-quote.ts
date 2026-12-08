import { truncateUtf16Text } from "./text";

export const MESSAGE_QUOTE_LIMIT_UTF16 = 3500;

/** A plain Markdown quotation for the composer and Telegram input. */
export function formatMessageQuote(source?: string): string {
  const quote = source?.replace(/\r\n?/g, "\n").trim();
  if (!quote) return "";
  return truncateUtf16Text(quote, MESSAGE_QUOTE_LIMIT_UTF16, "…").split("\n").map(line => `> ${line}`).join("\n");
}
