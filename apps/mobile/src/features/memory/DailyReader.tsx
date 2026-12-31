import { memo, useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, StyleSheet, Text, View } from "react-native";
import type { DailyPage } from "../../../../../shared/memory";
import { apiFetch, readJson } from "../../api/client";
import { LocalApiError, errorMessage } from "../../api/errors";
import { ErrorNotice } from "../../components/ErrorNotice";
import { MarkdownContent } from "../../components/MarkdownContent";
import { useTheme } from "../../theme";
import { useTranslation } from "../../i18n";

type Day = DailyPage["items"][number];

/** Dates are calendar labels from filenames, not instants in the reader's time zone. */
const Entry = memo(function Entry({ day }: { day: Day }) {
  const { language } = useTranslation();
  const { colors } = useTheme();
  const date = new Date(`${day.date}T00:00:00Z`);
  const valid = Number.isFinite(date.getTime()) && date.toISOString().startsWith(day.date);
  const label = valid ? date.toLocaleDateString(language, {
    timeZone: "UTC", month: "long", day: "numeric",
    ...(date.getUTCFullYear() !== new Date().getFullYear() && { year: "numeric" }),
  }) : day.date;
  const weekday = valid ? date.toLocaleDateString(language, { timeZone: "UTC", weekday: "short" }) : "";
  return <View testID={`daily-entry-${day.date}`} style={{ paddingVertical: 18, gap: 8 }}>
    <Text accessibilityRole="header" selectable style={{ fontSize: 17, fontWeight: "600", lineHeight: 26, color: colors.text }}>
      {label}{weekday && <Text style={{ fontSize: 13, fontWeight: "400", color: colors.muted }}>{`   ${weekday}`}</Text>}
    </Text>
    <MarkdownContent content={day.content} />
  </View>;
});

export function DailyReader({ assistantId }: { assistantId: string }) {
  return <DayList key={assistantId} assistantId={assistantId} />;
}

function DayList({ assistantId }: { assistantId: string }) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const [items, setItems] = useState<Day[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>();
  const [viewport, setViewport] = useState(0);
  const [height, setHeight] = useState(0);
  const pending = useRef<AbortController | undefined>(undefined);
  // Empty string requests the newest page. Undefined means the end of the stream.
  const cursor = useRef<string | undefined>("");
  const failed = useRef(false);
  const load = useCallback(async (retry = false) => {
    const before = cursor.current;
    if (before === undefined || pending.current || (failed.current && !retry)) return;
    const request = pending.current = new AbortController();
    failed.current = false;
    setLoading(true);
    setError(undefined);
    try {
      const query = before ? `?before=${encodeURIComponent(before)}` : "";
      const response = await apiFetch(`/api/assistants/${encodeURIComponent(assistantId)}/days${query}`, { signal: request.signal });
      const page = await readJson<DailyPage>(response);
      if (request.signal.aborted) return;
      if (!Array.isArray(page?.items) || !page.items.every(item => typeof item?.date === "string" && typeof item.content === "string"))
        throw new LocalApiError("api.invalidResponse", 502);
      const next = page.nextBefore;
      cursor.current = typeof next === "string" && next && (!before || next < before) ? next : undefined;
      // The cursor is exclusive. Never replace an entry the reader may already be viewing.
      const additions = new Map<string, Day>();
      for (const item of page.items) {
        if ((!before || item.date < before) && item.content.trim()) additions.set(item.date, item);
      }
      const batch = [...additions.values()].sort((a, b) => b.date.localeCompare(a.date));
      setItems(old => {
        const last = old.at(-1)?.date;
        return last ? old.concat(batch.filter(day => day.date < last)) : batch;
      });
    } catch (cause) {
      if (request.signal.aborted) return;
      failed.current = true;
      setError(cause);
    } finally {
      if (pending.current === request) {
        pending.current = undefined;
        setLoading(false);
      }
    }
  }, [assistantId]);

  useEffect(() => {
    void load();
    return () => { pending.current?.abort(); pending.current = undefined; };
  }, [load]);
  useEffect(() => {
    if (!loading && !error && (!items.length || (viewport > 0 && height > 0 && height <= viewport + 1))) void load();
  }, [items, height, viewport, loading, error, load]);

  const separator = useCallback(() => <View
    style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.line }} />, [colors.line]);
  const render = useCallback(({ item }: { item: Day }) => <Entry day={item} />, []);
  const more = useCallback(() => { void load(); }, [load]);
  const feedback = loading ? <ActivityIndicator color={colors.muted} style={{ paddingVertical: 20 }}
    accessibilityLabel={t(items.length ? "memory.dailyMore" : "memory.dailyLoading")} /> : error ? (
    <View style={{ paddingVertical: 16 }}>
      <ErrorNotice message={errorMessage(error, t(items.length ? "memory.dailyOlderError" : "memory.dailyError"), t)}
        testID={items.length ? "daily-reader-load-more-error" : "daily-reader-error"}
        actionLabel={t("memory.retry")} onAction={() => void load(true)} />
    </View>
  ) : undefined;
  return <FlatList testID="daily-reader-list" style={{ flex: 1, minHeight: 0 }} contentContainerStyle={styles.content}
    data={items} renderItem={render} keyExtractor={item => item.date} ItemSeparatorComponent={separator}
    ListEmptyComponent={feedback ?? <Text testID="daily-reader-empty" style={{ color: colors.muted, textAlign: "center", paddingTop: 40 }}>
      {t("memory.dailyEmpty")}
    </Text>}
    ListFooterComponent={items.length ? feedback : undefined}
    onLayout={event => setViewport(event.nativeEvent.layout.height)} onContentSizeChange={(_, h) => setHeight(h)}
    onEndReached={more} onEndReachedThreshold={0.4} showsVerticalScrollIndicator={height > viewport + 1} />;
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, width: "100%", maxWidth: 750, alignSelf: "center", paddingHorizontal: 20, paddingBottom: 32 },
});
