/** Bound UTF-16 code units without splitting surrogate pairs. */
export function truncateUtf16Text(value: string, limit: number, suffix = "..."): string {
  const boundedLimit = Math.max(0, Math.floor(limit));
  if (value.length <= boundedLimit) return value;

  const safePrefix = (text: string, maxUnits: number) => {
    let end = Math.min(text.length, maxUnits);
    if (end > 0) {
      const last = text.charCodeAt(end - 1);
      if (last >= 0xd800 && last <= 0xdbff) end--;
    }
    return text.slice(0, end);
  };
  const ending = safePrefix(suffix, boundedLimit);
  const contentLimit = Math.max(0, boundedLimit - ending.length);
  return `${safePrefix(value, contentLimit)}${ending}`;
}
