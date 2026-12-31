import { useState } from "react";
import { ActivityIndicator, Modal, Text, View } from "react-native";
import { AppScrollView } from "../../components/AppScrollView";
import { ConfirmationDialogContent } from "../../components/ConfirmationDialog";
import { ErrorNotice } from "../../components/ErrorNotice";
import { FormInput } from "../../components/FormInput";
import { MarkdownContent } from "../../components/MarkdownContent";
import { TactilePressable } from "../../components/TactilePressable";
import { useDismissOnBack } from "../../hooks/useDismissOnBack";
import { useTranslation } from "../../i18n";
import { radii, useTheme } from "../../theme";
import type { useMemoryEditor } from "./useMemoryEditor";

export { useMemoryEditor } from "./useMemoryEditor";
type Editor = ReturnType<typeof useMemoryEditor>;

/** One editor for the shared user profile, guidance and each assistant's own memory. */
export function MemoryEditor({ editor, disabled = false }: { editor: Editor; disabled?: boolean }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [editing, setEditing] = useState(false);
  const { confirmReload: confirm, setConfirmReload: setConfirm } = editor;
  useDismissOnBack(confirm, () => setConfirm(false), { capture: true });
  const busy = disabled || editor.loading || editor.saving;
  const retry = () => editor.dirty ? setConfirm(true) : void editor.reload();
  return <View style={{ flex: 1, minHeight: 0, paddingHorizontal: 20, paddingBottom: 12, gap: 10 }}>
    {editor.failure && <ErrorNotice message={t(`memory.${editor.failure}`)}
      actionLabel={t("common.reloadContent")} onAction={retry} busy={busy} testID="memory-error" />}
    {editor.loading && <ActivityIndicator accessibilityLabel={t("settings.loading")} color={colors.muted} />}
    {editor.ready && (editing ? (
      <FormInput autoFocus multiline editable={!busy} value={editor.content}
        accessibilityLabel={t("memory.edit")} testID="memory-source-input"
        autoCorrect={false} autoCapitalize="none" onChangeText={editor.setContent}
        onBlur={() => setEditing(false)} style={{ flex: 1, fontSize: 16, lineHeight: 25 }} />
    ) : (
      <AppScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1 }} showScrollbar>
        <TactilePressable variant="plain" stateFill={false} scaleTo={1} onPress={() => setEditing(true)} disabled={busy}
          testID="memory-preview" accessibilityRole="button" accessibilityLabel={t("memory.edit")}
          style={{ flexGrow: 1 }} faceStyle={{ flexGrow: 1, alignItems: "stretch", justifyContent: "flex-start",
            paddingHorizontal: 10, paddingVertical: 12, minHeight: 44, borderRadius: radii.control }}>
          {editor.content.trim() ? <MarkdownContent content={editor.content} />
            : <Text style={{ color: colors.muted }}>{t("memory.empty")}</Text>}
        </TactilePressable>
      </AppScrollView>
    ))}
    <Modal transparent visible={confirm} animationType="fade" onRequestClose={() => setConfirm(false)}>
      <ConfirmationDialogContent title={t("assistant.discardTitle")} message={t("memory.reloading")}
        confirmLabel={t("common.reloadContent")} cancelLabel={t("assistant.keepEditing")}
        onCancel={() => setConfirm(false)} onConfirm={() => { setConfirm(false); void editor.reload(); }} />
    </Modal>
  </View>;
}
