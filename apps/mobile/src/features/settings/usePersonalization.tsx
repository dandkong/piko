import { useState } from "react";
import { Modal, Text, View } from "react-native";
import { ChevronRight } from "lucide-react-native";
import { ConfirmationDialogContent } from "../../components/ConfirmationDialog";
import { TactilePressable } from "../../components/TactilePressable";
import { PrimaryTextButton, TextButton } from "../../components/TextButton";
import { useDismissOnBack } from "../../hooks/useDismissOnBack";
import { useTranslation } from "../../i18n";
import { useTheme } from "../../theme";
import { MemoryEditor, useMemoryEditor } from "../memory/MemoryEditor";
import { SettingsDetailPage } from "./SettingsDetailPage";
import { SettingsSection } from "./SettingsSection";

type DocumentKey = "about" | "rules";
const keys: DocumentKey[] = ["about", "rules"];

/** Both documents share one save action. A failed write keeps its draft; successful writes stay saved. */
export function usePersonalization(open: boolean, onClose: () => void, onSaved: () => void) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [page, setPage] = useState<DocumentKey>();
  const [visited, setVisited] = useState<Partial<Record<DocumentKey, boolean>>>({});
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const docs = {
    about: useMemoryEditor(open && visited.about ? "/api/settings/about" : undefined),
    rules: useMemoryEditor(open && visited.rules ? "/api/settings/rules" : undefined),
  };
  const dirty = keys.some(key => docs[key].dirty);
  const disabled = busy || keys.some(key => docs[key].dirty && docs[key].loading);
  const close = () => {
    setPage(undefined);
    setVisited({});
    setConfirm(false);
    onClose();
  };
  const dismiss = () => {
    if (disabled) return;
    if (dirty) setConfirm(true);
    else close();
  };
  const back = () => { if (!busy) setPage(undefined); };
  useDismissOnBack(open && !confirm && !(page && docs[page].confirmReload), page ? back : dismiss);
  useDismissOnBack(confirm, () => setConfirm(false), { capture: true });
  const save = async () => {
    if (disabled || !dirty) return;
    setBusy(true);
    try {
      for (const key of keys) {
        if (!docs[key].dirty) continue;
        try { await docs[key].save(); }
        catch { setPage(key); return; }
      }
      setPage(undefined);
      onSaved();
    } finally { setBusy(false); }
  };
  const section = <SettingsSection title={t("settings.personal")}>
    {keys.map(key => <TactilePressable key={key} variant="plain" scaleTo={1} accessibilityRole="button"
      testID={`settings-${key}`} accessibilityLabel={t(`settings.${key}`)} disabled={busy}
      onPress={() => { setVisited(current => ({ ...current, [key]: true })); setPage(key); }}
      faceStyle={{ minHeight: 56, flexDirection: "row", alignItems: "center", paddingHorizontal: 16, gap: 10 }}>
      <Text style={{ flex: 1, color: colors.text, fontSize: 15, fontWeight: "600" }}>{t(`settings.${key}`)}</Text>
      {docs[key].dirty && <View accessibilityLabel={t("memory.unsaved")}
        style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors.blueDark }} />}
      <ChevronRight color={colors.muted} size={17} strokeWidth={1.8} />
    </TactilePressable>)}
  </SettingsSection>;
  const footer = <View style={{ flexDirection: "row", gap: 10, justifyContent: "flex-end" }}>
    <TextButton label={t("common.cancel")} onPress={dirty ? dismiss : back} disabled={disabled}>
      <Text style={{ color: colors.text }}>{t("common.cancel")}</Text>
    </TextButton>
    <PrimaryTextButton label={t("assistant.save")} testID="settings-personal-save" disabled={disabled || !dirty}
      text={busy ? t("common.saving") : undefined} onPress={() => void save()} />
  </View>;
  const overlay = page && open ? <SettingsDetailPage title={t(`settings.${page}`)} onBack={back}
    footer={footer} contentKey={page} testID={`settings-${page}-editor`}>
    <MemoryEditor editor={docs[page]} disabled={busy} />
  </SettingsDetailPage> : undefined;
  const confirmation = confirm && <Modal transparent visible animationType="fade" onRequestClose={() => setConfirm(false)}>
    <ConfirmationDialogContent title={t("assistant.discardTitle")} message={t("assistant.discardMessage")}
      confirmLabel={t("assistant.discard")} cancelLabel={t("assistant.keepEditing")}
      onCancel={() => setConfirm(false)} onConfirm={close} />
  </Modal>;
  return { section, overlay, footer: dirty ? footer : undefined, confirmation, dismiss };
}
