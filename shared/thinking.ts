import type { ThinkingLevel } from "./runtime";

const order: readonly ThinkingLevel[] = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

/** Prefer the first supported level at or above the requested level, otherwise the highest supported level. */
export function compatibleThinking(available: readonly ThinkingLevel[], requested: ThinkingLevel = "off"): ThinkingLevel {
  const index = order.indexOf(requested);
  return order.slice(index).find(level => available.includes(level))
    ?? order.findLast(level => available.includes(level))
    ?? "off";
}
