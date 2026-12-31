import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Keyboard, View, type GestureResponderEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppShell } from "./AppShell";
import type { AppTab } from "../../navigation";
import { shouldFocusComposerAfterSwitch, useWindowAdaptation } from "../../adaptation";
import { ChatComposer } from "../chat/ChatComposer";
import { ChatProvider, type ChatStore } from "../chat/ChatProvider";
import { ChatTab, MESSAGE_GAP } from "../chat/ChatTab";
import { AttachmentPreviewPanel } from "../chat/AttachmentPreviewPanel";
import type { MessageAttachment } from "../../../../../shared/chat";
import { useSideChats } from "../chat/side-chats";
import { refreshModelReadiness } from "../chat/useConversationObservation";
import { useAppEvents } from "../../api/useAppEvents";
import { useReplySound } from "../chat/reply-sound";
import { ArtifactsTab } from "../artifacts/ArtifactsScreen";
import { ArtifactPreviewPanel } from "../artifacts/ArtifactPreviewPanel";
import type { ArtifactEntry } from "../../../../../shared/artifacts";
import { TasksTab } from "../tasks/TasksScreen";
import { ContentPreviewPanel } from "../../components/ContentPreviewPanel";
import { TaskExecutionPreviewPanel, type TaskExecutionPreviewTarget } from "../tasks/TaskExecutionPreviewPanel";
import { DesktopSidebar, NavigationDrawer } from "./NavigationDrawer";
import type { SideChatActions } from "./SideChatList";
import { AssistantEditor, useAssistants, type AssistantActions } from "./Assistants";
import { MAIN_ASSISTANT, assistantId, assistantKey } from "../../../../../shared/assistants";
import { SettingsSheet } from "../settings/SettingsSheet";
import { ErrorNotice } from "../../components/ErrorNotice";
import type { FeedbackTone, FeedbackToastMessage } from "../../components/FeedbackToast";
import { errorMessage } from "../../api/errors";
import { useTranslation } from "../../i18n";

type DataTab = Exclude<AppTab, "Chat">;

/** Visited tabs and conversations keep their data owners, not their hidden UI. */
export function MainScreen() {
  const { t, language } = useTranslation();
  const [tab, setTab] = useState<AppTab>("Chat");
  const [visitedTabs, setVisitedTabs] = useState<readonly DataTab[]>([]);
  const [selectedId, setSelectedId] = useState<string>();
  const [deletingSideChatId, setDeletingSideChatId] = useState<string>();
  const [visited, setVisited] = useState<string[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [artifactPreview, setArtifactPreview] = useState<ArtifactEntry>();
  const [attachmentPreview, setAttachmentPreview] = useState<MessageAttachment>();
  const [taskPromptPreview, setTaskPromptPreview] = useState<string>();
  const [executionPreview, setExecutionPreview] = useState<TaskExecutionPreviewTarget>();
  const [toastMessage, setToastMessage] = useState<FeedbackToastMessage>();
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [headerHeight, setHeaderHeight] = useState(0);
  // The footer is shared by all conversations; an unchanged layout need not emit onLayout on a switch.
  const [footerHeight, setFooterHeight] = useState(0);
  const [activeChat, setActiveChat] = useState<{
    id?: string;
    chat: ChatStore;
  }>();
  const { navigationMode, wideShell } = useWindowAdaptation();
  const [focusRequest, setFocusRequest] = useState<{ id?: string }>();
  const clearFocusRequest = useCallback(() => setFocusRequest(undefined), []);
  const { bottom: bottomSafeInset } = useSafeAreaInsets();
  const sidebar = navigationMode === "sidebar";
  const drawerOpen = !sidebar && menuOpen;
  const activeId = tab === "Chat" ? selectedId : undefined;
  const sides = useSideChats();
  const directory = useAssistants();
  const [editingAssistant, setEditingAssistant] = useState<string>();
  const { playReplySound } = useReplySound();
  const [unreadIds, setUnreadIds] = useState<ReadonlySet<string>>(() => new Set());
  const [mainUnread, setMainUnread] = useState(false);
  const isMainChatActive = tab === "Chat" && selectedId === undefined;
  useEffect(() => {
    if (isMainChatActive) setMainUnread(false);
  }, [isMainChatActive]);
  const clearUnread = useCallback((id: string) => {
    setUnreadIds(current => {
      if (!current.has(id)) return current;
      const next = new Set(current);
      next.delete(id);
      return next;
    });
  }, []);
  const lastReply = useRef(new Map<string | null, bigint>());
  useAppEvents(notice => {
    if (notice.type === "ready" || notice.type === "side-chats-changed") sides.sync();
    if (notice.type === "ready" || notice.type === "assistants-changed") directory.sync();
    if (notice.type === "models-changed" || notice.type === "ready") refreshModelReadiness();
    if (notice.type !== "reply-completed") return;
    const id = notice.conversationId;
    const replyId = BigInt(notice.replyId);
    if ((lastReply.current.get(id) ?? 0n) >= replyId) return;
    lastReply.current.set(id, replyId);
    if (id === null) {
      if (!isMainChatActive) setMainUnread(true);
    } else if (id !== activeId) {
      setUnreadIds(current => current.has(id) ? current : new Set([...current, id]));
    }
    playReplySound();
  });
  useEffect(() => {
    if (sidebar) setMenuOpen(false);
  }, [sidebar]);
  const sideChatsRef = useRef(sides.items);
  sideChatsRef.current = sides.items;
  const chat = activeChat?.id === activeId ? activeChat?.chat : undefined;
  const onActiveChat = useCallback(
    (id: string | undefined, value: ChatStore) => {
      setActiveChat({ id, chat: value });
    },
    [],
  );
  const showToast = useCallback((message: string, tone: FeedbackTone = "error") => {
    clearTimeout(toastTimer.current);
    setToastMessage({ message, tone });
    toastTimer.current = setTimeout(() => setToastMessage(undefined), 5000);
  }, []);
  useEffect(() => () => clearTimeout(toastTimer.current), []);
  const onAttachmentDownloadError = useCallback(() => showToast(t("artifacts.downloadFailed")), [showToast, t]);
  const onQuoteFocus = useCallback(() => setFocusRequest({ id: activeId }), [activeId]);
  const requestSwitchFocus = (id: string | undefined, event?: GestureResponderEvent) => {
    const switching = tab !== "Chat" || selectedId !== id;
    setFocusRequest(switching && shouldFocusComposerAfterSwitch(event) ? { id } : undefined);
  };
  const selectTab = (value: AppTab, event?: GestureResponderEvent) => {
    if (value === "Chat") requestSwitchFocus(undefined, event);
    else clearFocusRequest();
    Keyboard.dismiss();
    setAttachmentPreview(undefined);
    setArtifactPreview(undefined);
    setTaskPromptPreview(undefined);
    setExecutionPreview(undefined);
    setTab(value);
    setMenuOpen(false);
    if (value === "Chat") setSelectedId(undefined);
    else setVisitedTabs(current => current.includes(value) ? current : [...current, value]);
  };
  const selectChat = (id: string, event?: GestureResponderEvent) => {
    requestSwitchFocus(id, event);
    clearUnread(id);
    Keyboard.dismiss();
    setAttachmentPreview(undefined);
    setArtifactPreview(undefined);
    setTaskPromptPreview(undefined);
    setExecutionPreview(undefined);
    setVisited((current) =>
      current.includes(id) ? current : [...current, id],
    );
    setSelectedId(id);
    setTab("Chat");
    setMenuOpen(false);
  };
  const generateSideChatTitle = useCallback(async (id: string) => {
    try {
      await sides.generateTitle(id);
      return true;
    } catch (cause) {
      showToast(errorMessage(cause, t("side.titleFailed"), t));
      return false;
    }
  }, [sides.generateTitle, showToast, t]);
  const onSideChatRunEnd = useCallback((id: string, requestIds: readonly string[]) => {
    if (assistantId(id) !== undefined || sideChatsRef.current.find(chat => chat.id === id)?.title.trim()) return;
    void sides.generateTitle(id, requestIds, true).catch(() => {});
  }, [sides.generateTitle]);
  const removeChat = async (id: string) => {
    if (sides.busy) return;
    setDeletingSideChatId(id);
    setSelectedId(current => current === id ? undefined : current);
    try {
      if (await sides.remove(id)) {
        clearUnread(id);
        setVisited(current => current.filter(value => value !== id));
      }
    } catch (cause) {
      showToast(errorMessage(cause, t("side.deleteFailed"), t));
      void sides.refresh();
    } finally {
      setDeletingSideChatId(undefined);
    }
  };
  useEffect(() => {
    const id = activeChat?.id;
    if (!id || !activeChat.chat.deleted) return;
    setSelectedId(current => current === id ? undefined : current);
    setVisited(current => current.filter(value => value !== id));
    clearUnread(id);
    if (assistantId(id) !== undefined) void directory.refresh();
    else void sides.refresh();
  }, [activeChat?.id, activeChat?.chat.deleted, directory.refresh, sides.refresh, clearUnread]);
  const navigationActions: SideChatActions & AssistantActions & {
    activeTab: AppTab;
    onSelectTab: (value: AppTab, event?: GestureResponderEvent) => void;
    onOpenSettings: () => void;
  } = {
    mainAssistant: directory.main,
    mainUnread,
    activeTab: tab,
    activeSideChatId: tab === "Chat" && assistantId(selectedId) === undefined ? selectedId : undefined,
    assistants: directory.assistants,
    activeAssistantId: tab === "Chat" ? assistantId(selectedId) : undefined,
    assistantError: directory.error,
    onRefreshAssistants: () => void directory.refresh(),
    onSelectAssistant: (id, event) => selectChat(assistantKey(id), event),
    onCreateAssistant: () => { clearFocusRequest(); setMenuOpen(false); setEditingAssistant("new"); },
    onEditAssistant: id => { clearFocusRequest(); setMenuOpen(false); setEditingAssistant(id); },
    onSelectTab: selectTab,
    sideChats: sides.items,
    unreadSideChatIds: unreadIds,
    unreadAssistantKeys: unreadIds,
    deletingSideChatId,
    sideChatBusy: sides.busy,
    sideChatLoading: sides.loading,
    sideChatError: sides.error,
    onRefreshSideChats: () => void sides.refresh(),
    onSelectSideChat: selectChat,
    onCreateSideChat: async () => {
      try {
        const value = await sides.create();
        if (value) selectChat(value.id);
      } catch (cause) { showToast(errorMessage(cause, t("side.createUnconfirmed"), t)); }
    },
    onRenameSideChat: sides.rename,
    onGenerateSideChatTitle: generateSideChatTitle,
    onDeleteSideChat: removeChat,
    onOpenSettings: () => { clearFocusRequest(); setSettingsOpen(true); },
  };
  const currentAssistantId = tab === "Chat" ? assistantId(selectedId) : undefined;
  const chatIdentity = currentAssistantId
    ? directory.assistants.find(item => item.id === currentAssistantId)
    : directory.main;
  return (
    <AppShell
      wide={wideShell}
      sidebar={sidebar ? <DesktopSidebar {...navigationActions} /> : undefined}
      menuOpen={drawerOpen}
      toastMessage={toastMessage}
      onOpenMenu={() => {
        clearFocusRequest();
        Keyboard.dismiss();
        setMenuOpen(true);
      }}
      onCloseMenu={() => setMenuOpen(false)}
      drawer={
        <NavigationDrawer
          {...navigationActions}
          open={drawerOpen}
          onClose={() => setMenuOpen(false)}
          covered={settingsOpen || !!editingAssistant}
        />
      }
      sheet={
        <>
          <SettingsSheet
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            onToast={showToast}
          />
          {editingAssistant && (
            <AssistantEditor
              key={editingAssistant}
              id={editingAssistant}
              onClose={() => setEditingAssistant(undefined)}
              onSaved={(saved, created) => {
                setEditingAssistant(undefined);
                if (saved) directory.apply(saved);
                void directory.refresh();
                if (created && saved && saved.id !== MAIN_ASSISTANT.id) {
                  selectChat(assistantKey(saved.id));
                }
                showToast(t(created ? "assistant.created" : "assistant.saved"), "info");
              }}
              onDeleted={id => {
                const key = assistantKey(id);
                clearUnread(key);
                setEditingAssistant(undefined);
                setSelectedId(current => current === key ? undefined : current);
                setVisited(current => current.filter(value => value !== key));
                void directory.refresh();
                showToast(t("assistant.deleted"), "info");
              }}
            />
          )}
          <AttachmentPreviewPanel file={attachmentPreview} onClose={() => setAttachmentPreview(undefined)} />
          <ContentPreviewPanel open={taskPromptPreview !== undefined} title={t("tasks.prompt")}
            closeLabel={t("tasks.closePrompt")} onClose={() => setTaskPromptPreview(undefined)}
            content={taskPromptPreview ?? ""} format="markdown" testID="task-prompt-preview-panel" />
          <TaskExecutionPreviewPanel target={executionPreview} onClose={() => setExecutionPreview(undefined)} />
          <ArtifactPreviewPanel
            file={artifactPreview}
            onClose={() => setArtifactPreview(undefined)}
          />
        </>
      }
      identity={chatIdentity}
      onPressAvatar={chatIdentity ? () => {
        clearFocusRequest();
        Keyboard.dismiss();
        setMenuOpen(false);
        setEditingAssistant(chatIdentity.id);
      } : undefined}
      status={chat?.status ?? ""}
      footerHeight={footerHeight}
      onHeaderHeightChange={(value) => {
        if (value > 0) setHeaderHeight(value);
      }}
      onFooterHeightChange={(value) => {
        if (tab !== "Chat" || value <= 0) return;
        setFooterHeight(value);
      }}
      composer={
        tab === "Chat" && chat ? (
          <ChatComposer
            key={activeId ?? "main"}
            recipientName={chatIdentity?.name ?? ""}
            focusRequested={!!focusRequest && focusRequest.id === activeId}
            onFocusRequestHandled={clearFocusRequest}
            draft={chat.draft}
            onChange={chat.setDraft}
            loading={chat.loading}
            busy={chat.busy}
            submitting={chat.submitting}
            onSend={(text, mode) => void chat.send(text, { mode })}
            onStop={chat.stop}
            attachments={chat.attachments}
            attaching={chat.attaching}
            onAttach={() => void chat.attach()}
            onPasteFiles={chat.pasteFiles}
            onRemoveAttachment={chat.removeAttachment}
          />
        ) : null
      }
    >
      {!directory.main && directory.error ? (
        <View style={{ paddingTop: Math.max(headerHeight + MESSAGE_GAP, 72), zIndex: 3 }}>
          <ErrorNotice
            message={directory.error}
            actionLabel={language === "zh-CN" ? "重新加载" : "Reload"}
            onAction={() => void directory.refresh()}
            testID="main-assistant-missing-error"
          />
        </View>
      ) : null}
      <TabPanels
        tab={tab}
        visited={visitedTabs}
        topInset={headerHeight + MESSAGE_GAP}
        bottomInset={bottomSafeInset + MESSAGE_GAP}
        onArtifactPreview={setArtifactPreview}
        onTaskPromptPreview={setTaskPromptPreview}
        onExecutionPreview={setExecutionPreview}
        onToast={showToast}
      />
      {[undefined, ...visited].map((id) => (
        <ChatConversation
          key={id ?? "main"}
          conversationId={id}
          onToast={showToast}
          active={id === activeId}
          visible={tab === "Chat" && id === selectedId}
          onActiveChat={onActiveChat}
          onSideChatRunEnd={onSideChatRunEnd}
          onAttachmentPreview={setAttachmentPreview}
          onDownloadError={onAttachmentDownloadError}
          onQuoteFocus={onQuoteFocus}
          headerHeight={headerHeight}
          footerHeight={footerHeight}
        />
      ))}
    </AppShell>
  );
}

// Memoization keeps the owner-to-shell layout notification from causing a render loop.
// Only a chat's own state or layout/selection changes update its provider.
const ChatConversation = memo(function ChatConversation({
  conversationId,
  active,
  visible,
  onActiveChat,
  onToast,
  onSideChatRunEnd,
  ...layout
}: {
  conversationId?: string;
  active: boolean;
  visible: boolean;
  onActiveChat: (id: string | undefined, chat: ChatStore) => void;
  onToast: (message: string) => void;
  onSideChatRunEnd: (id: string, requestIds: readonly string[]) => void;
} & Parameters<typeof ChatTab>[0]) {
  return (
    <ChatProvider
      conversationId={conversationId}
      active={active}
      onActiveChat={onActiveChat}
      onToast={onToast}
      onSideChatRunEnd={onSideChatRunEnd}
    >
      {visible ? <ChatTab {...layout} /> : null}
    </ChatProvider>
  );
});

function TabPanels({
  tab,
  visited,
  topInset,
  bottomInset,
  onArtifactPreview,
  onTaskPromptPreview,
  onExecutionPreview,
  onToast,
}: {
  tab: AppTab;
  visited: readonly DataTab[];
  topInset: number;
  bottomInset: number;
  onArtifactPreview: (file: ArtifactEntry) => void;
  onTaskPromptPreview: (prompt: string) => void;
  onExecutionPreview: (target: TaskExecutionPreviewTarget) => void;
  onToast: (message: string, tone?: FeedbackTone) => void;
}) {
  const layout = { topInset, bottomInset, onToast };
  return <>
    {visited.includes("Artifacts") && <ArtifactsTab {...layout} visible={tab === "Artifacts"} onPreview={onArtifactPreview} />}
    {visited.includes("Tasks") && <TasksTab {...layout} visible={tab === "Tasks"} onPreviewPrompt={onTaskPromptPreview} onPreviewExecution={onExecutionPreview} />}
  </>;
}
