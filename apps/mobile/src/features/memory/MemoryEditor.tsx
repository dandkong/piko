import { useState } from "react";
import { ActivityIndicator, Modal, Text, View } from "react-native";
import { AppScrollView } from "../../components/AppScrollView";
import { ConfirmationDialogContent } from "../../components/ConfirmationDialog";
import { ErrorNotice } from "../../components/ErrorNotice";
import { FormInput } from "../../components/FormInput";
import { MarkdownContent } from "../../components/MarkdownContent";
import { TactilePressable } from "../../components/TactilePressable";
import { TextButton } from "../../components/TextButton";
import { contentMarkdown } from "../../components/markdown";
import { useDismissOnBack } from "../../hooks/useDismissOnBack";
import { useTranslation } from "../../i18n";
import { radii, useTheme } from "../../theme";
import type { useMemoryEditor } from "./useMemoryEditor";

export { useMemoryEditor } from "./useMemoryEditor";
type Editor = ReturnType<typeof useMemoryEditor>;

// Preserve the exact Markdown outside the selected block, including whitespace and references.
function blocks(text: string) {
  const lines = [0];
  for (const match of text.matchAll(/\r\n|\r|\n/g)) lines.push(match.index + match[0].length);
  const starts = [0];
  for (const token of contentMarkdown.parse(text, {})) {
    if (token.level !== 0 || !token.map) continue;
    const start = lines[token.map[0]];
    if (start !== undefined && start > starts[starts.length - 1]! && (starts.length > 1 || text.slice(0, start).trim())) starts.push(start);
  }
  return starts.map((start, i) => {
    const part = text.slice(start, starts[i + 1]);
    const gap = part.match(/(?:\r\n|\r|\n)+$/)?.[0] ?? "";
    return { body: part.slice(0, part.length - gap.length), gap };
  });
}

function DocumentBody({ editor, disabled }: { editor: Editor; disabled: boolean }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  // Hold the original ranges while typing: a new heading/blank line must not remount the input.
  const [active, setActive] = useState<{ index: number; parts: ReturnType<typeof blocks> }>();
  const parts = active?.parts ?? blocks(editor.content);
  const select = (index: number) => setActive({ index, parts });
  return <AppScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 28, gap: 4 }}
    keyboardShouldPersistTaps="handled" showScrollbar>
    {parts.map((part, i) => active?.index === i ? (
      <FormInput key={i} autoFocus multiline editable={!disabled}
        accessibilityLabel={t("memory.editBlock")} testID="memory-block-input" value={part.body}
        style={{ minHeight: 76, height: Math.min(360, 32 + 25 * part.body.split("\n").length), fontSize: 16, lineHeight: 25 }}
        onChangeText={body => {
          const next = parts.map((p, j) => j === i ? { ...p, body } : p);
          setActive({ index: i, parts: next });
          editor.setContent(next.map(p => p.body + p.gap).join(""));
        }}
        onBlur={() => setActive(undefined)} />
    ) : (
      <TactilePressable key={i} variant="plain" scaleTo={1} onPress={() => select(i)} disabled={disabled}
        testID={`memory-block-${i}`} accessibilityRole="button" accessibilityLabel={part.body || t("memory.editBlock")}
        faceStyle={{ alignItems: "stretch", paddingHorizontal: 10, paddingVertical: 7, minHeight: 44, borderRadius: radii.control }}>
        {part.body.trim() ? <MarkdownContent content={part.body} /> : <Text style={{ color: colors.muted }}>{t("memory.empty")}</Text>}
      </TactilePressable>
    ))}
  </AppScrollView>;
}

/** One editor for the shared user profile, guidance and each assistant's own memory. */
export function MemoryEditor({ editor, disabled = false }: { editor: Editor; disabled?: boolean }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [raw, setRaw] = useState(false);
  const { confirmReload: confirm, setConfirmReload: setConfirm } = editor;
  useDismissOnBack(confirm, () => setConfirm(false), { capture: true });
  const busy = disabled || editor.loading || editor.saving;
  const retry = () => editor.dirty ? setConfirm(true) : void editor.reload();
  return <View style={{ flex: 1, minHeight: 0, paddingHorizontal: 20, paddingBottom: 12, gap: 10 }}>
    {editor.failure && <ErrorNotice message={t(`memory.${editor.failure}`)}
      actionLabel={t("common.reloadContent")} onAction={retry} busy={busy} testID="memory-error" />}
    {editor.loading && <ActivityIndicator accessibilityLabel={t("settings.loading")} color={colors.muted} />}
    {editor.ready && <>
      <View style={{ flexDirection: "row", alignSelf: "flex-end", gap: 3, paddingVertical: 4 }}>
        {([false, true] as const).map(source => {
          const title = source ? "Markdown" : t("memory.body");
          return <TextButton key={title} testID={source ? "memory-source" : "memory-body"} label={title}
            disabled={busy} accessibilityState={{ selected: raw === source }} onPress={() => setRaw(source)}
            variant={raw === source ? "soft" : "plain"}>
            <Text style={{ color: raw === source ? colors.text : colors.muted }}>{title}</Text>
          </TextButton>;
        })}
      </View>
      {raw ? <FormInput multiline value={editor.content} editable={!busy} autoCorrect={false} autoCapitalize="none"
        testID="memory-source-input" accessibilityLabel="Markdown" onChangeText={editor.setContent}
        style={{ flex: 1, fontSize: 16, lineHeight: 25 }} /> : <DocumentBody editor={editor} disabled={busy} />}
    </>}
    <Modal transparent visible={confirm} animationType="fade" onRequestClose={() => setConfirm(false)}>
      <ConfirmationDialogContent title={t("assistant.discardTitle")} message={t("memory.reloading")}
        confirmLabel={t("common.reloadContent")} cancelLabel={t("assistant.keepEditing")}
        onCancel={() => setConfirm(false)} onConfirm={() => { setConfirm(false); void editor.reload(); }} />
    </Modal>
  </View>;
}
