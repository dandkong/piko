import { AssistantAvatar } from "./AssistantAvatar";
import type { GestureResponderEvent } from "react-native";
import { useCallback, useEffect, useRef, useState, type ComponentRef } from "react";
import { Keyboard, Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Plus, Settings } from "lucide-react-native";
import { assistantKey, ASSISTANT_AVATARS, DEFAULT_ASSISTANT_AVATAR, ASSISTANT_NAME_LIMIT, ASSISTANT_DESCRIPTION_LIMIT, ASSISTANT_INSTRUCTIONS_LIMIT, type AssistantDetail, type AssistantListItem, type AssistantDraft, type AssistantSummary } from "../../../../../shared/assistants";
import { apiFetch, readJson } from "../../api/client";
import { createUuidV4 } from "../../utils/uuid";
import { radii, useTheme, useThemeStyles, type ThemeColors } from "../../theme";
import { useTranslation } from "../../i18n";
import { FormInput } from "../../components/FormInput";
import { FloatingPanel } from "../../components/FloatingPanel";
import { SettingsRow } from "../settings/SettingsSection";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppScrollView } from "../../components/AppScrollView";
import { TactilePressable } from "../../components/TactilePressable";
import { DangerTextButton, PrimaryTextButton, TextButton } from "../../components/TextButton";
import { ConfirmationDialogContent } from "../../components/ConfirmationDialog";
import { ConversationNavRow } from "./ConversationNavRow";
import { AnchoredMenuContent } from "../../components/AnchoredMenu";
import { AssistantSettingsCard } from "./AssistantModelSettings";
import { useDismissOnBack } from "../../hooks/useDismissOnBack";

const avatarRowHeight = 52;
const pickerPadding = 6;
const pickerChrome = (pickerPadding + 1) * 2; // Inner padding and border on both sides.
const avatarRowPeek = 24;

const hiddenToken = "••••••••";
const blank: AssistantDraft = { name: "", description: "", instructions: "", avatarId: DEFAULT_ASSISTANT_AVATAR };
const path = (id: string) => `/api/assistants/${encodeURIComponent(id)}`;
async function json<T>(url: string, method = "GET", body?: unknown, timeoutMs = 10000): Promise<T> {
  return readJson<T>(await apiFetch(url, { method, ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), timeoutMs }));
}
export function useAssistants() {
  const { t } = useTranslation();
  const [items, setItems] = useState<AssistantListItem[]>([]);
  const [error, setError] = useState("");
  const version = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const refresh = useCallback(async () => {
    const current = ++version.current;
    try {
      const value = await json<AssistantListItem[]>("/api/assistants");
      if (current !== version.current) return;
      setItems(value);
      setError("");
    } catch (error) {
      if (current === version.current) setError(error instanceof Error ? error.message : t("assistant.loadFailed"));
    }
  }, [t]);
  const sync = useCallback(() => {
    if (timer.current !== undefined) return;
    timer.current = setTimeout(() => {
      timer.current = undefined;
      void refresh();
    }, 60);
  }, [refresh]);
  useEffect(() => {
    void refresh();
    return () => { version.current++; clearTimeout(timer.current); timer.current = undefined; };
  }, [refresh]);
  return { items, error, refresh, sync };
}
export type AssistantActions = { assistants: AssistantListItem[]; unreadAssistantKeys: ReadonlySet<string>; activeAssistantId?: string; assistantError?: string; onRefreshAssistants: () => void; onSelectAssistant: (id: string, event?: GestureResponderEvent) => void; onCreateAssistant: () => void; onEditAssistant: (id: string) => void };
export function AssistantList({ assistants, unreadAssistantKeys, activeAssistantId, assistantError, onRefreshAssistants, onSelectAssistant, onCreateAssistant, onEditAssistant }: AssistantActions) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const { width, height } = useWindowDimensions();
  const anchors = useRef(new Map<string, ComponentRef<typeof View>>());
  const [menu, setMenu] = useState<{ id: string; left: number; top: number }>();
  const closeMenu = () => setMenu(undefined);
  useDismissOnBack(!!menu, closeMenu, { capture: true });
  useEffect(() => { setMenu(undefined); }, [width, height]);
  return <View style={{ gap: 2 }}><View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 10 }}><Text style={{ color: colors.muted, fontSize: 14 }}>{t("assistant.title")}</Text><Pressable accessibilityRole="button" accessibilityLabel={t("assistant.new")} onPress={onCreateAssistant} style={{ padding: 10 }}><Plus size={19} color={colors.text} /></Pressable></View>
    {assistantError ? <Text onPress={onRefreshAssistants} style={{ color: colors.danger, padding: 12 }}>{assistantError} · {t("side.reload")}</Text> : null}
    {assistants.map(a => <ConversationNavRow key={a.id} title={a.name} avatarId={a.avatarId ?? DEFAULT_ASSISTANT_AVATAR}
      busy={a.busy} unread={unreadAssistantKeys.has(assistantKey(a.id))} statusTestID="assistant-chat"
      label={a.name} selected={activeAssistantId === a.id} onPress={event => onSelectAssistant(a.id, event)} testID={`assistant-chat-${a.id}`}
      menuRef={node => { if (node) anchors.current.set(a.id, node); else anchors.current.delete(a.id); }}
      menuLabel={t("assistant.menu", { name: a.name })} menuOpen={menu?.id === a.id} menuTestID="assistant-menu-button"
      onMenu={() => anchors.current.get(a.id)?.measureInWindow((x, y, w, h) => {
        setMenu({ id: a.id, left: Math.max(10, Math.min(width - 186, x + w - 176)), top: Math.max(10, Math.min(height - 60, y + h + 4)) });
      })} />)}
    <Modal transparent visible={!!menu} animationType="fade" onRequestClose={closeMenu}>
      {menu && <AnchoredMenuContent left={menu.left} top={menu.top} width={176} closeLabel={t("side.closeMenu")} onClose={closeMenu} testID="assistant-menu"
        actions={[{ id: "settings", label: t("assistant.settings"), accessibilityLabel: t("assistant.settings"),
          icon: <Settings size={18} strokeWidth={1.8} color={colors.text} />,
          onPress: () => { closeMenu(); onEditAssistant(menu.id); } }]} />}
    </Modal>
  </View>;
}
export function AssistantEditor({ id, onClose, onSaved, onDeleted }: { id: string | "new"; onClose: () => void; onSaved: (a: AssistantSummary) => void; onDeleted: (id: string) => void }) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const [draft, setDraft] = useState<AssistantDraft>(blank);
  const [telegramBotBound, setTelegramBotBound] = useState(false);
  const [telegramBotUsername, setTelegramBotUsername] = useState<string>();
  const [telegramBotToken, setTelegramBotToken] = useState<string>();
  const [initial, setInitial] = useState<AssistantDraft>(blank);
  const [loaded, setLoaded] = useState(id === "new");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const styles = useThemeStyles(createEditorStyles);
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const avatarAnchor = useRef<ComponentRef<typeof View>>(null);
  const [picker, setPicker] = useState<{ left: number; top: number; width: number; height: number }>();
  useEffect(() => setPicker(undefined), [width, height]);
  const closePicker = () => setPicker(undefined);
  const openPicker = () => {
    Keyboard.dismiss();
    avatarAnchor.current?.measureInWindow((x, y, anchorWidth, anchorHeight) => {
      const minX = insets.left + 12;
      const maxX = width - insets.right - 12;
      const menuWidth = Math.min(304, maxX - minX);
      if (menuWidth <= 0) return;
      const maxHeight = pickerChrome + 4 * avatarRowHeight;
      const below = y + anchorHeight + 6;
      const belowSpace = height - insets.bottom - 12 - below;
      const aboveSpace = y - insets.top - 18;
      const useBelow = belowSpace >= maxHeight || belowSpace >= aboveSpace;
      const availableHeight = Math.min(maxHeight, useBelow ? belowSpace : aboveSpace);
      const contentHeight = availableHeight - pickerChrome;
      if (contentHeight <= 0) return;
      // When a short viewport nearly fits a whole number of rows, leave a visible partial row.
      const remainder = contentHeight % avatarRowHeight;
      const menuHeight = contentHeight >= 2 * avatarRowHeight && remainder < avatarRowPeek
        ? availableHeight - remainder - avatarRowHeight + avatarRowPeek
        : availableHeight;
      setPicker({ left: Math.max(minX, Math.min(maxX - menuWidth, x + (anchorWidth - menuWidth) / 2)),
        top: useBelow ? below : y - menuHeight - 6, width: menuWidth, height: menuHeight });
    });
  };
  const columns = picker ? Math.max(1, Math.min(4, Math.floor((picker.width - pickerChrome) / 52))) : 4;
  const avatarCellWidth = `${100 / columns}%` as const;
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [taskCount, setTaskCount] = useState(0);
  const requestId = useRef(createUuidV4());
  const lastCreateDraft = useRef<string | undefined>(undefined);
  useEffect(() => { if (id === "new") return; let active = true; void json<AssistantDetail>(path(id)).then(a => { if (!active) return; const value = { name: a.name, description: a.description, instructions: a.instructions, avatarId: a.avatarId ?? DEFAULT_ASSISTANT_AVATAR }; setDraft(value); setInitial(value); setTelegramBotBound(!!a.telegramBotBound); setTelegramBotUsername(a.telegramBotUsername); setTaskCount(a.taskCount ?? 0); setLoaded(true); }).catch(e => { if (active) setError(e instanceof Error ? e.message : t("assistant.loadFailed")); }); return () => { active = false; }; }, [id]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial) || telegramBotToken !== undefined;
  const close = () => { if (busy) return; if (picker) { closePicker(); return; } onClose(); };
  useDismissOnBack(!confirmDelete && !picker, close, { capture: true });
  const save = async () => { if (busy || !draft.name.trim()) return; setBusy(true); setError(""); if (id === "new") { const value = JSON.stringify(draft); if (lastCreateDraft.current !== undefined && lastCreateDraft.current !== value) requestId.current = createUuidV4(); lastCreateDraft.current = value; } try { const result = await json<AssistantDetail>(id === "new" ? "/api/assistants" : path(id), id === "new" ? "POST" : "PATCH", id === "new" ? { requestId: requestId.current, ...draft } : { ...draft, telegramBotToken }, telegramBotToken === undefined ? undefined : 30000); onSaved(result); } catch (e) { setError(e instanceof Error ? e.message : t("assistant.saveFailed")); } finally { setBusy(false); } };
  const remove = async () => { if (id === "new" || busy) return; setBusy(true); setError(""); try { const response = await apiFetch(path(id), { method: "DELETE", timeoutMs: 10000 }); if (!response.ok) await readJson(response); onDeleted(id); } catch (e) { setError(e instanceof Error ? e.message : t("assistant.deleteFailed")); setConfirmDelete(false); } finally { setBusy(false); } };
  const input = (field: "name" | "description" | "instructions", maxLength: number) => {
    const multiline = field !== "name";
    return <FormInput
      editable={loaded && !busy}
      accessibilityLabel={t(`assistant.${field}`)}
      value={draft[field]}
      onChangeText={value => setDraft(d => ({ ...d, [field]: value }))}
      maxLength={maxLength}
      multiline={multiline}
      style={styles[field]}
    />;
  };
  const saveLabel = t(id === "new" ? "assistant.create" : "assistant.save");
  const canSave = loaded && !busy && !!draft.name.trim() && (id === "new" || dirty);
  return <>
    <FloatingPanel open title={t(id === "new" ? "assistant.new" : "assistant.settings")}
      onClose={close} closeLabel={t("common.close")} testID="assistant-settings-sheet">
      <View style={styles.content}>
        <View style={styles.avatar}>
          <AssistantAvatar avatarId={draft.avatarId} size={56} />
          <View ref={avatarAnchor} collapsable={false}>
            <TextButton label={t("assistant.avatar")} disabled={!loaded || busy} accessibilityState={{ expanded: !!picker }} onPress={openPicker}>
              <Text style={styles.buttonText}>{t("assistant.avatar")}</Text>
            </TextButton>
          </View>
        </View>
        <AssistantSettingsCard id={id !== "new" && loaded ? id : undefined}>
          <SettingsRow label={t("assistant.name")}>{input("name", ASSISTANT_NAME_LIMIT)}</SettingsRow>
          <View style={styles.field}>
            <Text style={styles.label}>{t("assistant.description")}</Text>
            {input("description", ASSISTANT_DESCRIPTION_LIMIT)}
          </View>
          <View style={styles.field}>
            <Text style={styles.label}>{t("assistant.instructions")}</Text>
            {input("instructions", ASSISTANT_INSTRUCTIONS_LIMIT)}
          </View>
          {id !== "new" && <View style={styles.field}>
            <Text style={styles.label}>{t("assistant.telegramToken")}{telegramBotUsername ? ` · @${telegramBotUsername}` : ""}</Text>
            <FormInput accessibilityLabel={t("assistant.telegramToken")} editable={loaded && !busy}
              secureTextEntry autoCorrect={false} autoCapitalize="none" autoComplete="off" maxLength={256}
              value={telegramBotToken ?? (telegramBotBound ? hiddenToken : "")}
              onChangeText={value => {
                const next = value.replaceAll("•", "");
                setTelegramBotToken(next !== "" || telegramBotBound ? next : undefined);
              }} />
          </View>}
        </AssistantSettingsCard>
        {error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
        <View style={styles.actions}>
          <PrimaryTextButton label={saveLabel} disabled={!canSave} onPress={() => void save()} />
          {id !== "new" && <DangerTextButton label={t("assistant.delete")} disabled={busy} onPress={() => setConfirmDelete(true)} />}
        </View>
      </View>
    </FloatingPanel>
    <Modal transparent visible={!!picker} animationType="fade" onRequestClose={closePicker}>
      {picker && <View style={StyleSheet.absoluteFill}>
        <Pressable accessibilityRole="button" accessibilityLabel={t("common.close")} onPress={closePicker} style={StyleSheet.absoluteFill} />
        <View style={[styles.picker, picker]} testID="assistant-avatar-picker">
          <AppScrollView style={styles.pickerScroll} contentContainerStyle={styles.grid} keyboardShouldPersistTaps="handled">
            {ASSISTANT_AVATARS.map((avatarId, index) => <TactilePressable key={avatarId} accessibilityRole="button" accessibilityLabel={t("assistant.avatarChoice", { number: index + 1 })}
              selected={avatarId === draft.avatarId} variant="plain" style={{ width: avatarCellWidth }} faceStyle={[styles.avatarFace, avatarId === draft.avatarId && styles.avatarSelected]}
              onPress={() => { setDraft(d => ({ ...d, avatarId })); closePicker(); }}>
              <AssistantAvatar avatarId={avatarId} size={40} />
            </TactilePressable>)}
          </AppScrollView>
        </View>
      </View>}
    </Modal>
    <Modal transparent visible={confirmDelete} onRequestClose={() => { if (!busy) setConfirmDelete(false); }}>
      <ConfirmationDialogContent title={t("assistant.delete")}
        message={taskCount > 0 ? t("assistant.deleteWithTaskCount", { count: taskCount }) : t("assistant.deleteMessage")}
        confirmLabel={t("common.delete")}
        busy={busy} onCancel={() => setConfirmDelete(false)} onConfirm={() => void remove()} />
    </Modal>
  </>;
}

const createEditorStyles = (colors: ThemeColors) => StyleSheet.create({
  content: { gap: 16 },
  avatar: { alignItems: "center", gap: 6, paddingTop: 8 },
  field: { gap: 8, paddingHorizontal: 16, paddingVertical: 12 },
  label: { color: colors.text, fontSize: 15, lineHeight: 21, fontWeight: "600" },
  name: { width: 280, maxWidth: "64%", flexShrink: 1 },
  description: { minHeight: 68 },
  instructions: { minHeight: 136 },
  actions: { marginHorizontal: 20, gap: 12 },
  buttonText: { color: colors.text },
  error: { marginHorizontal: 20, color: colors.danger },
  picker: { position: "absolute", padding: pickerPadding, borderWidth: 1, borderColor: colors.line, borderRadius: radii.card,
    backgroundColor: colors.panel, shadowColor: "#000000", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.16, shadowRadius: 14, elevation: 8 },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  pickerScroll: { flex: 1, minHeight: 0 },
  avatarFace: { minHeight: avatarRowHeight, alignItems: "center", justifyContent: "center", borderRadius: radii.control },
  avatarSelected: { borderWidth: 1, borderColor: colors.text },
});
