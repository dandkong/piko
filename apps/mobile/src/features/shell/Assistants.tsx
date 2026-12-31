import { AssistantAvatar } from "./AssistantAvatar";
import type { GestureResponderEvent } from "react-native";
import { useCallback, useEffect, useRef, useState, type ComponentRef } from "react";
import { Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, View, type ViewStyle, useWindowDimensions } from "react-native";
import { ChevronRight, Pencil, Plus } from "lucide-react-native";
import {
  assistantKey,
  ASSISTANT_AVATARS,
  DEFAULT_ASSISTANT_AVATAR,
  ASSISTANT_NAME_LIMIT,
  ASSISTANT_DESCRIPTION_LIMIT,
  ASSISTANT_INSTRUCTIONS_LIMIT,
  MAIN_ASSISTANT,
  type AssistantDetail,
  type AssistantListItem,
  type AssistantDraft,
  type AssistantSummary,
} from "../../../../../shared/assistants";
import type { AssistantModelPreferences } from "../../../../../shared/settings";
import { apiFetch, readJson } from "../../api/client";
import { errorMessage } from "../../api/errors";
import { createUuidV4 } from "../../utils/uuid";
import { radii, useTheme, useThemeStyles, type ThemeColors, type ThemeStateColors } from "../../theme";
import { useTranslation } from "../../i18n";
import { FormInput } from "../../components/FormInput";
import { FloatingPanel } from "../../components/FloatingPanel";
import { SettingsRow, SettingsSection } from "../settings/SettingsSection";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppScrollView } from "../../components/AppScrollView";
import { ErrorNotice } from "../../components/ErrorNotice";
import { IconButton } from "../../components/IconButton";
import { TactilePressable } from "../../components/TactilePressable";
import { DangerTextButton, PrimaryTextButton, TextButton } from "../../components/TextButton";
import { ConfirmationDialogContent } from "../../components/ConfirmationDialog";
import { AssistantNavRow } from "./ConversationNavRow";
import { AssistantModelRows, useAssistantModelSettings } from "./AssistantModelSettings";
import { useDismissOnBack } from "../../hooks/useDismissOnBack";
import { DailyReader } from "../memory/DailyReader";
import { MemoryEditor, useMemoryEditor } from "../memory/MemoryEditor";

type AssistantTab = "profile" | "memory" | "daily";


const webHiddenPaneStyle = Platform.OS === "web"
  ? ({ visibility: "hidden" } as unknown as ViewStyle)
  : undefined;

const avatarRowHeight = 52;
const pickerPadding = 6;
const pickerChrome = (pickerPadding + 1) * 2; // Inner padding and border on both sides.
const avatarRowPeek = 24;

const blank: AssistantDraft = { name: "", description: "", instructions: "", avatarId: DEFAULT_ASSISTANT_AVATAR };
const path = (id: string) => `/api/assistants/${encodeURIComponent(id)}`;
type AssistantPatchBody = AssistantDraft & {
  telegramBotToken?: string;
  modelPreferences?: AssistantModelPreferences;
};

async function json<T>(url: string, method = "GET", body?: unknown, timeoutMs = 10000): Promise<T> {
  return readJson<T>(await apiFetch(url, {
    method,
    ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    timeoutMs,
  }));
}

export function useAssistants() {
  const { t, language } = useTranslation();
  const translateRef = useRef(t);
  translateRef.current = t;
  const [items, setItems] = useState<AssistantListItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [fetchError, setFetchError] = useState("");
  const [missingMain, setMissingMain] = useState(false);
  const version = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const refresh = useCallback(async () => {
    const current = ++version.current;
    try {
      const value = await json<AssistantListItem[]>("/api/assistants");
      if (current !== version.current) return;
      setItems(value);
      setMissingMain(!value.some(item => item.id === MAIN_ASSISTANT.id));
      setFetchError("");
    } catch (cause) {
      if (current === version.current) {
        setFetchError(errorMessage(cause, translateRef.current("assistant.loadFailed"), translateRef.current));
      }
    } finally {
      if (current === version.current) setLoaded(true);
    }
  }, []);
  const sync = useCallback(() => {
    if (timer.current !== undefined) return;
    timer.current = setTimeout(() => {
      timer.current = undefined;
      void refresh();
    }, 60);
  }, [refresh]);
  const apply = useCallback((saved: AssistantSummary) => {
    setItems(current => current.map(item => item.id === saved.id ? { ...item, ...saved } : item));
  }, []);
  useEffect(() => {
    void refresh();
    return () => { version.current++; clearTimeout(timer.current); timer.current = undefined; };
  }, [refresh]);
  const main = items.find(item => item.id === MAIN_ASSISTANT.id);
  const assistants = items.filter(item => item.id !== MAIN_ASSISTANT.id);
  const error = fetchError || (missingMain
    ? (language === "zh-CN" ? "助手名录缺少主助手" : "Main assistant missing from assistant directory")
    : "");
  return { main, assistants, loaded, error, refresh, sync, apply };
}

export type AssistantActions = {
  mainAssistant?: AssistantListItem;
  mainUnread?: boolean;
  assistants: AssistantListItem[];
  unreadAssistantKeys: ReadonlySet<string>;
  activeAssistantId?: string;
  assistantError?: string;
  onRefreshAssistants: () => void;
  onSelectAssistant: (id: string, event?: GestureResponderEvent) => void;
  onCreateAssistant: () => void;
  onEditAssistant: (id: string) => void;
};

export function AssistantList({
  mainAssistant,
  assistants,
  unreadAssistantKeys,
  activeAssistantId,
  assistantError,
  onRefreshAssistants,
  onSelectAssistant,
  onCreateAssistant,
  onEditAssistant,
}: AssistantActions) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  return (
    <View style={{ gap: 2 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingLeft: 10, paddingRight: 4 }}>
        <Text style={{ color: colors.muted, fontSize: 14 }}>{t("assistant.title")}</Text>
        <IconButton label={t("assistant.new")} onPress={onCreateAssistant} variant="plain" size="sm" testID="assistant-create-button">
          <Plus size={19} strokeWidth={1.8} color={colors.text} />
        </IconButton>
      </View>
      {mainAssistant && assistantError ? (
        <Text onPress={onRefreshAssistants} style={{ color: colors.danger, padding: 12 }}>
          {assistantError} · {t("side.reload")}
        </Text>
      ) : null}
      {assistants.map(a => (
        <AssistantNavRow
          key={a.id}
          title={a.name}
          avatarId={a.avatarId ?? DEFAULT_ASSISTANT_AVATAR}
          busy={a.busy}
          unread={unreadAssistantKeys.has(assistantKey(a.id))}
          statusTestID="assistant-chat"
          label={t("assistant.openChat", { name: a.name })}
          avatarLabel={t("assistant.openProfile", { name: a.name })}
          selected={activeAssistantId === a.id}
          onPress={event => onSelectAssistant(a.id, event)}
          onAvatarPress={() => onEditAssistant(a.id)}
          testID={`assistant-chat-${a.id}`}
          avatarTestID={`assistant-avatar-${a.id}`}
        />
      ))}
    </View>
  );
}

export function AssistantEditor({
  id,
  onClose,
  onSaved,
  onDeleted,
}: {
  id: string | "new";
  onClose: () => void;
  onSaved: (a: AssistantSummary | undefined, created: boolean) => void;
  onDeleted: (id: string) => void;
}) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const translateRef = useRef(t);
  translateRef.current = t;
  const isNew = id === "new";
  const isMain = id === MAIN_ASSISTANT.id;
  const canDelete = !isNew && !isMain;

  const [tab, setTab] = useState<AssistantTab>("profile");
  const [memoryVisited, setMemoryVisited] = useState(false);
  const [dailyVisited, setDailyVisited] = useState(false);
  const [draft, setDraft] = useState<AssistantDraft>(blank);
  const [initial, setInitial] = useState<AssistantDraft>(blank);
  const [telegramBotBound, setTelegramBotBound] = useState(false);
  const [telegramBotUsername, setTelegramBotUsername] = useState<string>();
  const [telegramBotToken, setTelegramBotToken] = useState<string>();
  const [loaded, setLoaded] = useState(isNew);
  const [profileReload, setProfileReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [telegramOpen, setTelegramOpen] = useState(false);
  const [tokenInput, setTokenInput] = useState("");
  const [taskCount, setTaskCount] = useState(0);
  const requestId = useRef(createUuidV4());
  const lastCreateDraft = useRef<string | undefined>(undefined);

  const model = useAssistantModelSettings(isNew ? undefined : id);
  const memory = useMemoryEditor(!isNew && memoryVisited ? `${path(id)}/memory` : undefined);
  const styles = useThemeStyles(createEditorStyles);
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const avatarAnchor = useRef<ComponentRef<typeof View>>(null);
  const [picker, setPicker] = useState<{ left: number; top: number; width: number; height: number }>();

  useEffect(() => setPicker(undefined), [width, height]);
  const closePicker = () => setPicker(undefined);
  const openPicker = () => {
    if (!loaded || busy) return;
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
      setPicker({
        left: Math.max(minX, Math.min(maxX - menuWidth, x + (anchorWidth - menuWidth) / 2)),
        top: useBelow ? below : y - menuHeight - 6,
        width: menuWidth,
        height: menuHeight,
      });
    });
  };
  const columns = picker ? Math.max(1, Math.min(4, Math.floor((picker.width - pickerChrome) / 52))) : 4;
  const avatarCellWidth = `${100 / columns}%` as const;

  useEffect(() => {
    if (isNew) return;
    let active = true;
    setError("");
    void json<AssistantDetail>(path(id))
      .then(a => {
        if (!active) return;
        const value = {
          name: a.name,
          description: a.description,
          instructions: a.instructions,
          avatarId: a.avatarId ?? DEFAULT_ASSISTANT_AVATAR,
        };
        setDraft(value);
        setInitial(value);
        setTelegramBotBound(!!a.telegramBotBound);
        setTelegramBotUsername(a.telegramBotUsername);
        setTaskCount(a.taskCount ?? 0);
        setLoaded(true);
      })
      .catch(cause => {
        if (active) setError(errorMessage(cause, translateRef.current("assistant.loadFailed"), translateRef.current));
      });
    return () => { active = false; };
  }, [id, isNew, profileReload]);

  const selectTab = (next: AssistantTab) => {
    if (isNew || busy) return;
    Keyboard.dismiss();
    setTab(next);
    if (next === "memory") setMemoryVisited(true);
    if (next === "daily") setDailyVisited(true);
  };

  const profileFieldsDirty =
    draft.name !== initial.name ||
    draft.description !== initial.description ||
    draft.instructions !== initial.instructions ||
    draft.avatarId !== initial.avatarId;
  const profileDirty = profileFieldsDirty || telegramBotToken !== undefined || model.dirty;
  const memoryDirty = !isNew && memory.dirty;
  const dirty = profileDirty || memoryDirty;
  const profileSaveable = loaded && !!draft.name.trim();
  const canSave = !busy && !memory.loading && (isNew
    ? profileSaveable
    : (dirty && (!profileDirty || profileSaveable)));

  const close = () => {
    if (busy) return;
    if (picker) { closePicker(); return; }
    if (telegramOpen) { setTelegramOpen(false); return; }
    if (dirty) { setConfirmDiscard(true); return; }
    onClose();
  };

  useDismissOnBack(!confirmDelete && !confirmDiscard && !telegramOpen && !picker && !memory.confirmReload, close, { capture: true });
  useDismissOnBack(!!picker, closePicker, { capture: true });
  useDismissOnBack(telegramOpen, () => setTelegramOpen(false), { capture: true });
  useDismissOnBack(confirmDiscard, () => setConfirmDiscard(false), { capture: true });
  useDismissOnBack(confirmDelete, () => { if (!busy) setConfirmDelete(false); }, { capture: true });

  const save = async () => {
    if (!canSave) return;
    setBusy(true);
    setError("");
    let memorySavedThisRun = false;
    if (isNew) {
      const value = JSON.stringify(draft);
      if (lastCreateDraft.current !== undefined && lastCreateDraft.current !== value) {
        requestId.current = createUuidV4();
      }
      lastCreateDraft.current = value;
    }
    try {
      if (!isNew && memoryDirty) {
        try {
          await memory.save();
          memorySavedThisRun = true;
        } catch {
          // The editor owns the actionable error, including conflicts and reload.
          setTab("memory");
          return;
        }
      }
      if (isNew) {
        const result = await json<AssistantDetail>(
          "/api/assistants",
          "POST",
          { requestId: requestId.current, ...draft },
          10000,
        );
        onSaved(result, true);
        return;
      }
      if (!profileDirty) {
        onSaved(
          loaded
            ? { id, name: initial.name, description: initial.description, avatarId: initial.avatarId }
            : undefined,
          false,
        );
        return;
      }
      const body: AssistantPatchBody = {
        ...draft,
        ...(telegramBotToken === undefined ? {} : { telegramBotToken }),
        ...(model.dirty ? { modelPreferences: model.draft } : {}),
      };
      const result = await json<AssistantDetail>(
        path(id),
        "PATCH",
        body,
        telegramBotToken === undefined ? 10000 : 30000,
      );
      onSaved(result, false);
    } catch (cause) {
      const message = errorMessage(cause, t("assistant.saveFailed"), t);
      setError(memorySavedThisRun ? t("memory.partial", { reason: message }) : message);
      if (!isNew) setTab("profile");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!canDelete || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await apiFetch(path(id), { method: "DELETE", timeoutMs: 10000 });
      if (!response.ok) await readJson(response);
      onDeleted(id);
    } catch (cause) {
      setError(errorMessage(cause, t("assistant.deleteFailed"), t));
      setConfirmDelete(false);
    } finally {
      setBusy(false);
    }
  };

  const input = (field: "name" | "description" | "instructions", maxLength: number) => {
    const multiline = field !== "name";
    return (
      <FormInput
        editable={loaded && !busy}
        accessibilityLabel={t(`assistant.${field}`)}
        testID={`assistant-${field}-input`}
        value={draft[field]}
        onChangeText={value => setDraft(d => ({ ...d, [field]: value }))}
        maxLength={maxLength}
        multiline={multiline}
        style={styles[field]}
      />
    );
  };

  const openTelegram = () => {
    if (!loaded || busy) return;
    Keyboard.dismiss();
    setTokenInput("");
    setTelegramOpen(true);
  };

  const confirmTelegramToken = () => {
    const next = tokenInput.trim();
    if (!next) return;
    setTelegramBotToken(next);
    setTelegramOpen(false);
    setTokenInput("");
  };

  const telegramStatusText = telegramBotToken === ""
    ? t("assistant.telegramPendingUnbind")
    : telegramBotToken
      ? t(telegramBotBound ? "assistant.telegramPendingReplace" : "assistant.telegramPendingBind")
      : telegramBotBound
        ? (telegramBotUsername ? `@${telegramBotUsername}` : t("assistant.telegramBound"))
        : t("assistant.telegramUnbound");

  const saveLabel = t(isNew ? "assistant.create" : "assistant.save");
  const title = isNew
    ? (draft.name.trim() || t("assistant.new"))
    : (draft.name.trim() || t("assistant.profile"));
  const showNameHint = !isNew && tab === "memory" && profileDirty && loaded && !draft.name.trim();

  const footer = (
    <View style={styles.footerWrap}>
      {showNameHint ? <Text style={styles.footerHint} testID="assistant-name-required-hint">{t("memory.nameRequired")}</Text> : null}
      <View style={styles.footerBar}>
        <View style={styles.footerLeft}>
          {canDelete && tab === "profile" ? (
            <DangerTextButton
              label={t("assistant.deleteShort")}
              disabled={busy}
              onPress={() => setConfirmDelete(true)}
              testID="assistant-delete-button"
            />
          ) : null}
        </View>
        <View style={styles.footerRight}>
          <TextButton
            label={t("common.cancel")}
            disabled={busy}
            onPress={close}
            testID="assistant-cancel-button"
          >
            <Text style={styles.buttonText}>{t("common.cancel")}</Text>
          </TextButton>
          <PrimaryTextButton
            label={saveLabel}
            text={busy ? t("common.saving") : saveLabel}
            disabled={!canSave}
            onPress={() => void save()}
            testID="assistant-save-button"
          />
        </View>
      </View>
    </View>
  );

  return (
    <>
      <FloatingPanel
        open
        title={title}
        leading={tab !== "profile" ? <AssistantAvatar avatarId={draft.avatarId} size={44} /> : (
          <View ref={avatarAnchor} collapsable={false}>
            <TactilePressable accessibilityRole="button" accessibilityLabel={t("assistant.avatar")}
              accessibilityState={{ expanded: !!picker }} disabled={!loaded || busy} onPress={openPicker}
              variant="plain" scaleTo={0.95} faceStyle={styles.avatarTap} testID="assistant-avatar-button">
              <AssistantAvatar avatarId={draft.avatarId} size={44} />
              <View style={styles.avatarEdit}><Pencil size={11} strokeWidth={1.8} color={colors.muted} /></View>
            </TactilePressable>
          </View>
        )}
        onClose={close}
        closeLabel={t("common.close")}
        footer={tab === "daily" ? undefined : footer}
        fixedContent
        testID="assistant-settings-sheet"
      >
        <View style={styles.body}>
          {!isNew ? (
            <View role="tablist" accessibilityLabel={t("memory.tabs")} style={styles.tabs} testID="assistant-tabs">
              {(["profile", "memory", "daily"] as const).map(key => {
                const selected = tab === key;
                const tabDirty = key === "profile" ? profileDirty : key === "memory" ? memoryDirty : false;
                const label = t(key === "memory" ? "memory.tab" : `memory.${key}`);
                return (
                  <TactilePressable
                    key={key}
                    accessibilityRole="tab"
                    accessibilityLabel={tabDirty ? `${label} (${t("memory.unsaved")})` : label}
                    accessibilityState={{ selected }}
                    onPress={() => selectTab(key)}
                    variant="plain"
                    stateFill={false}
                    scaleTo={1}
                    faceStyle={styles.tabFace}
                    testID={`assistant-tab-${key}`}
                  >
                    <View style={styles.tabLabelWrap}>
                      <Text style={[styles.tabText, selected && styles.tabTextActive]}>{label}</Text>
                      {tabDirty ? <View style={styles.tabDirtyDot} testID={`assistant-tab-dirty-${key}`} /> : null}
                    </View>
                    {selected ? <View style={styles.tabIndicator} /> : null}
                  </TactilePressable>
                );
              })}
            </View>
          ) : null}

          <View style={styles.panes}>
            <View
              style={[styles.pane, tab !== "profile" && styles.hiddenPane]}
              pointerEvents={tab === "profile" ? "auto" : "none"}
              accessibilityElementsHidden={tab !== "profile"}
              importantForAccessibility={tab === "profile" ? "auto" : "no-hide-descendants"}
              testID="assistant-pane-profile"
            >
              <AppScrollView
                style={styles.profileScroll}
                contentContainerStyle={styles.profileContent}
                showScrollbar
                keyboardShouldPersistTaps="handled"
              >
                <View style={styles.content}>
                  <SettingsSection testID="assistant-fields">
                    <SettingsRow label={t("assistant.name")}>{input("name", ASSISTANT_NAME_LIMIT)}</SettingsRow>
                    <View style={styles.field}>
                      <Text style={styles.label}>{t("assistant.description")}</Text>
                      {input("description", ASSISTANT_DESCRIPTION_LIMIT)}
                    </View>
                    <View style={styles.field}>
                      <Text style={styles.label}>{t("assistant.instructions")}</Text>
                      {input("instructions", ASSISTANT_INSTRUCTIONS_LIMIT)}
                    </View>
                  </SettingsSection>

                  {!isNew ? (
                    <SettingsSection testID="assistant-preferences">
                      {model.snapshot ? (
                        <AssistantModelRows
                          snapshot={model.snapshot}
                          draft={model.draft}
                          disabled={!loaded || busy}
                          onSelectModel={model.selectModel}
                          onSelectThinking={model.selectThinking}
                        />
                      ) : null}
                      <TactilePressable
                        accessibilityRole="button"
                        accessibilityLabel={`${t("assistant.telegram")}: ${telegramStatusText}`}
                        disabled={!loaded || busy}
                        onPress={openTelegram}
                        variant="plain"
                        scaleTo={1}
                        faceStyle={styles.telegramRow}
                        testID="assistant-telegram-row"
                      >
                        <Text style={styles.label}>{t("assistant.telegram")}</Text>
                        <View style={styles.telegramValue}>
                          <Text numberOfLines={1} style={styles.telegramStatus}>{telegramStatusText}</Text>
                          <ChevronRight size={17} strokeWidth={1.8} color={colors.muted} />
                        </View>
                      </TactilePressable>
                    </SettingsSection>
                  ) : null}

                  {model.notice ? <Text style={styles.notice}>{model.notice}</Text> : null}
                  {model.error ? (
                    <View style={styles.noticeWrap}>
                      <ErrorNotice
                        message={model.error}
                        actionLabel={!model.snapshot ? t("common.reloadContent") : undefined}
                        onAction={!model.snapshot ? model.reload : undefined}
                        testID="assistant-model-error"
                      />
                    </View>
                  ) : null}
                  {error ? (
                    <View style={styles.noticeWrap}>
                      <ErrorNotice
                        message={error}
                        actionLabel={!loaded ? t("common.reloadContent") : undefined}
                        onAction={!loaded ? () => setProfileReload(n => n + 1) : undefined}
                        testID="assistant-profile-error"
                      />
                    </View>
                  ) : null}
                </View>
              </AppScrollView>
            </View>

            {!isNew && memoryVisited ? (
              <View
                style={[styles.pane, tab !== "memory" && styles.hiddenPane]}
                pointerEvents={tab === "memory" ? "auto" : "none"}
                accessibilityElementsHidden={tab !== "memory"}
                importantForAccessibility={tab === "memory" ? "auto" : "no-hide-descendants"}
                testID="assistant-pane-memory"
              >
                <MemoryEditor editor={memory} disabled={busy} />
              </View>
            ) : null}

            {!isNew && dailyVisited ? (
              <View
                style={[styles.pane, tab !== "daily" && styles.hiddenPane]}
                pointerEvents={tab === "daily" ? "auto" : "none"}
                accessibilityElementsHidden={tab !== "daily"}
                importantForAccessibility={tab === "daily" ? "auto" : "no-hide-descendants"}
                testID="assistant-pane-daily"
              >
                <DailyReader assistantId={id} />
              </View>
            ) : null}
          </View>
        </View>
      </FloatingPanel>

      <Modal transparent visible={!!picker} animationType="fade" onRequestClose={closePicker}>
        {picker ? (
          <View style={StyleSheet.absoluteFill}>
            <Pressable accessibilityRole="button" accessibilityLabel={t("common.close")} onPress={closePicker} style={StyleSheet.absoluteFill} />
            <View style={[styles.picker, picker]} testID="assistant-avatar-picker">
              <AppScrollView style={styles.pickerScroll} contentContainerStyle={styles.grid} keyboardShouldPersistTaps="handled">
                {ASSISTANT_AVATARS.map((avatarId, index) => (
                  <TactilePressable
                    key={avatarId}
                    accessibilityRole="button"
                    accessibilityLabel={t("assistant.avatarChoice", { number: index + 1 })}
                    selected={avatarId === draft.avatarId}
                    variant="plain"
                    style={{ width: avatarCellWidth }}
                    faceStyle={[styles.avatarFace, avatarId === draft.avatarId && styles.avatarSelected]}
                    onPress={() => { setDraft(d => ({ ...d, avatarId })); closePicker(); }}
                  >
                    <AssistantAvatar avatarId={avatarId} size={40} />
                  </TactilePressable>
                ))}
              </AppScrollView>
            </View>
          </View>
        ) : null}
      </Modal>

      <Modal transparent visible={telegramOpen} animationType="fade" onRequestClose={() => setTelegramOpen(false)}>
        {telegramOpen ? (
          <KeyboardAvoidingView style={styles.modalRoot} behavior={Platform.OS === "ios" ? "padding" : Platform.OS === "android" ? "height" : undefined}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("common.closeDialog", { title: t("assistant.telegram") })}
              style={[StyleSheet.absoluteFill, styles.modalScrim]}
              onPress={() => setTelegramOpen(false)}
            />
            <View role="dialog" accessibilityLabel={t("assistant.telegram")} accessibilityViewIsModal testID="assistant-telegram-dialog" style={styles.modalDialog}>
              <Text style={styles.modalTitle}>{t("assistant.telegram")}</Text>
              <Text style={styles.modalStatus}>{telegramStatusText}</Text>
              <FormInput
                accessibilityLabel={t("assistant.telegramToken")}
                autoFocus
                secureTextEntry
                autoCorrect={false}
                autoCapitalize="none"
                autoComplete="off"
                maxLength={256}
                placeholder={t("assistant.telegramPlaceholder")}
                value={tokenInput}
                onChangeText={setTokenInput}
                returnKeyType="done"
                onSubmitEditing={confirmTelegramToken}
                testID="assistant-telegram-input"
              />
              <View style={styles.modalActions}>
                <View style={styles.modalActionsLeft}>
                  {telegramBotBound && telegramBotToken !== "" ? (
                    <DangerTextButton
                      label={t("assistant.telegramUnbind")}
                      onPress={() => { setTelegramBotToken(""); setTelegramOpen(false); }}
                      testID="assistant-telegram-unbind"
                    />
                  ) : telegramBotToken !== undefined ? (
                    <TextButton
                      label={t("assistant.telegramUndo")}
                      onPress={() => { setTelegramBotToken(undefined); setTelegramOpen(false); }}
                      testID="assistant-telegram-reset"
                    >
                      <Text style={styles.buttonText}>{t("assistant.telegramUndo")}</Text>
                    </TextButton>
                  ) : null}
                </View>
                <View style={styles.modalActionsRight}>
                  <TextButton label={t("common.cancel")} onPress={() => setTelegramOpen(false)}>
                    <Text style={styles.mutedButtonText}>{t("common.cancel")}</Text>
                  </TextButton>
                  <PrimaryTextButton
                    label={t(telegramBotBound ? "assistant.telegramReplace" : "assistant.telegramBind")}
                    disabled={!tokenInput.trim()}
                    onPress={confirmTelegramToken}
                    testID="assistant-telegram-confirm"
                  />
                </View>
              </View>
            </View>
          </KeyboardAvoidingView>
        ) : null}
      </Modal>

      <Modal transparent visible={confirmDiscard} animationType="fade" onRequestClose={() => setConfirmDiscard(false)}>
        <ConfirmationDialogContent
          title={t("assistant.discardTitle")}
          message={t("assistant.discardMessage")}
          cancelLabel={t("assistant.keepEditing")}
          confirmLabel={t("assistant.discard")}
          onCancel={() => setConfirmDiscard(false)}
          onConfirm={() => { setConfirmDiscard(false); onClose(); }}
          testID="assistant-discard-dialog"
        />
      </Modal>

      <Modal transparent visible={confirmDelete} animationType="fade" onRequestClose={() => { if (!busy) setConfirmDelete(false); }}>
        <ConfirmationDialogContent
          title={t("assistant.delete")}
          message={taskCount > 0 ? t("assistant.deleteWithTaskCount", { count: taskCount }) : t("assistant.deleteMessage")}
          confirmLabel={t("common.delete")}
          busy={busy}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => void remove()}
          testID="assistant-delete-dialog"
        />
      </Modal>
    </>
  );
}

const createEditorStyles = (colors: ThemeColors, stateColors: ThemeStateColors) => StyleSheet.create({
  body: { flex: 1, minHeight: 0 },
  tabs: {
    flexDirection: "row",
    alignItems: "center",
    gap: 26,
    marginHorizontal: 20,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
    flexShrink: 0,
  },
  tabFace: {
    minWidth: 44,
    height: 46,
    paddingHorizontal: 2,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  tabLabelWrap: {
    flexDirection: "row",
    alignItems: "center",
    position: "relative",
  },
  tabText: {
    fontSize: 15,
    fontWeight: "500",
    color: colors.muted,
  },
  tabTextActive: {
    fontWeight: "600",
    color: colors.text,
  },
  tabDirtyDot: {
    position: "absolute",
    top: -1,
    right: -8,
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: stateColors.focus,
  },
  tabIndicator: {
    position: "absolute",
    bottom: -1,
    left: 2,
    right: 2,
    height: 2,
    borderRadius: 1,
    backgroundColor: colors.text,
  },
  panes: { flex: 1, minHeight: 0, position: "relative", overflow: "hidden" },
  pane: { flex: 1, minHeight: 0 },
  hiddenPane: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    opacity: 0,
    zIndex: -1,
    ...webHiddenPaneStyle,
  },
  profileScroll: { flex: 1, minHeight: 0 },
  profileContent: { flexGrow: 1, paddingBottom: 24 },
  content: { gap: 4 },
  avatarTap: { borderRadius: 22 },
  avatarEdit: { position: "absolute", bottom: -1, right: -2, width: 18, height: 18, borderRadius: 9,
    backgroundColor: colors.panel, borderColor: colors.line, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  field: { gap: 8, paddingHorizontal: 16, paddingVertical: 12 },
  label: { color: colors.text, fontSize: 15, lineHeight: 21, fontWeight: "600" },
  name: { width: 280, maxWidth: "64%", flexShrink: 1 },
  description: { minHeight: 68 },
  instructions: { minHeight: 136 },
  telegramRow: {
    minHeight: 56,
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  telegramValue: { flexShrink: 1, maxWidth: "64%", flexDirection: "row", alignItems: "center", gap: 6 },
  telegramStatus: { flexShrink: 1, color: colors.muted, fontSize: 14, lineHeight: 20 },
  notice: { marginHorizontal: 20, marginTop: 10, color: colors.muted, fontSize: 13, lineHeight: 19 },
  noticeWrap: { marginHorizontal: 20, marginTop: 10 },
  footerWrap: { gap: 8 },
  footerHint: { color: colors.danger, fontSize: 13, lineHeight: 18 },
  footerBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" },
  footerLeft: { flexDirection: "row", alignItems: "center" },
  footerRight: { flexDirection: "row", alignItems: "center", gap: 10, marginLeft: "auto" },
  buttonText: { color: colors.text, fontSize: 14 },
  mutedButtonText: { color: colors.muted, fontSize: 14 },
  picker: {
    position: "absolute",
    padding: pickerPadding,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.card,
    backgroundColor: colors.panel,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 14,
    elevation: 8,
  },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  pickerScroll: { flex: 1, minHeight: 0 },
  avatarFace: { minHeight: avatarRowHeight, alignItems: "center", justifyContent: "center", borderRadius: radii.control },
  avatarSelected: { borderWidth: 1, borderColor: colors.text },
  modalRoot: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24 },
  modalScrim: { backgroundColor: colors.scrim },
  modalDialog: {
    width: "100%",
    maxWidth: 380,
    padding: 22,
    gap: 14,
    borderRadius: radii.card,
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.line,
  },
  modalTitle: { color: colors.text, fontSize: 18, fontWeight: "600" },
  modalStatus: { color: colors.text, fontSize: 14, lineHeight: 20 },
  modalActions: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 4 },
  modalActionsLeft: { flexDirection: "row", alignItems: "center" },
  modalActionsRight: { flexDirection: "row", alignItems: "center", gap: 8, marginLeft: "auto" },
});
