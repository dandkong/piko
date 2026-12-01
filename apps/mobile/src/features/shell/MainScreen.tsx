import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentRef } from "react";
import { Keyboard, Platform, useWindowDimensions, type TextInput } from "react-native";
import { AppShell, WEB_SIDEBAR_BREAKPOINT, type AppTab } from "./AppShell";
import { ChatComposer } from "../chat/ChatComposer";
import { ChatProvider, type ChatStore } from "../chat/ChatProvider";
import { ChatTab, MESSAGE_GAP } from "../chat/ChatTab";
import { AttachmentPreviewPanel } from "../chat/AttachmentPreviewPanel";
import type { MessageAttachment } from "../../../../../shared/chat";
import { useSideChats } from "../chat/side-chats";
import { ArtifactsTab } from "../artifacts/ArtifactsScreen";
import { ArtifactPreviewPanel } from "../artifacts/ArtifactPreviewPanel";
import type { ArtifactEntry } from "../../../../../shared/artifacts";
import { PostsTab } from "../posts/PostsScreen";
import { PostPreviewPanel } from "../posts/PostPreviewPanel";
import type { PostSummary } from "../../../../../shared/posts";
import { TasksTab } from "../tasks/TasksScreen";
import { TaskExecutionPreviewPanel, type TaskExecutionPreviewTarget } from "../tasks/TaskExecutionPreviewPanel";
import { DesktopSidebar, NavigationDrawer } from "./NavigationDrawer";
import type { SideChatActions } from "./SideChatList";
import { SettingsSheet } from "../settings/SettingsSheet";
import type { FeedbackTone, FeedbackToastMessage } from "../../components/FeedbackToast";
import { errorMessage } from "../../api/errors";
import { useTranslation } from "../../i18n";

type DataTab = Exclude<AppTab, "Chat">;

/** Visited tabs and conversations keep their data owners, not their hidden UI. */
export function MainScreen() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<AppTab>("Chat");
  const [visitedTabs, setVisitedTabs] = useState<readonly DataTab[]>([]);
  const [selectedId, setSelectedId] = useState<string>();
  const [deletingSideChatId, setDeletingSideChatId] = useState<string>();
  const [visited, setVisited] = useState<string[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [artifactPreview, setArtifactPreview] = useState<ArtifactEntry>();
  const [attachmentPreview, setAttachmentPreview] = useState<MessageAttachment>();
  const [postPreview, setPostPreview] = useState<PostSummary>();
  const onPostDeleted = useCallback((id: string) => {
    setPostPreview(current => current?.id === id ? undefined : current);
  }, []);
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
  const { width } = useWindowDimensions();
  const desktop = Platform.OS === "web" && width >= WEB_SIDEBAR_BREAKPOINT;
  const drawerOpen = !desktop && menuOpen;
  const sides = useSideChats(desktop || drawerOpen);
  useEffect(() => {
    if (desktop) setMenuOpen(false);
  }, [desktop]);
  const sideChatsRef = useRef(sides.items);
  sideChatsRef.current = sides.items;
  const activeId = tab === "Chat" ? selectedId : undefined;
  const chat = activeChat?.id === activeId ? activeChat?.chat : undefined;
  const composerInput = useRef<ComponentRef<typeof TextInput>>(null);
  const [focusRequest, setFocusRequest] = useState(0);
  const lastFocusRequest = useRef(0);
  const composerReady = tab === "Chat" && !!chat;
  useLayoutEffect(() => {
    if (focusRequest === lastFocusRequest.current) return;
    if (tab === "Chat") {
      const input = composerInput.current;
      if (!composerReady || !input) return;
      if (Platform.OS === "web") (input as unknown as HTMLTextAreaElement).focus({ preventScroll: true });
      else input.focus();
    }
    lastFocusRequest.current = focusRequest;
  }, [composerReady, focusRequest, tab]);
  const { foreground, markSeen, seenReady } = sides;
  const loadedReplyId = chat?.latestReplyId && chat.messages.some(message => message.id === chat.latestReplyId && message.role === "assistant") ? chat.latestReplyId : undefined;
  useEffect(() => {
    if (foreground && seenReady && !drawerOpen && !settingsOpen && !attachmentPreview && activeId && loadedReplyId) markSeen(activeId, loadedReplyId);
  }, [activeId, attachmentPreview, drawerOpen, foreground, loadedReplyId, markSeen, seenReady, settingsOpen]);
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
  const selectTab = (value: AppTab) => {
    if (value !== "Chat") Keyboard.dismiss();
    setAttachmentPreview(undefined);
    setArtifactPreview(undefined);
    setPostPreview(undefined);
    setExecutionPreview(undefined);
    setTab(value);
    setMenuOpen(false);
    if (value === "Chat") {
      setSelectedId(undefined);
      setFocusRequest(request => request + 1);
    } else setVisitedTabs(current => current.includes(value) ? current : [...current, value]);
  };
  const selectChat = (id: string) => {
    setAttachmentPreview(undefined);
    setArtifactPreview(undefined);
    setPostPreview(undefined);
    setExecutionPreview(undefined);
    setVisited((current) =>
      current.includes(id) ? current : [...current, id],
    );
    setSelectedId(id);
    setTab("Chat");
    setMenuOpen(false);
    setFocusRequest(request => request + 1);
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
    if (sideChatsRef.current.find(chat => chat.id === id)?.title.trim()) return;
    void sides.generateTitle(id, requestIds, true).catch(() => {});
  }, [sides.generateTitle]);
  const removeChat = async (id: string) => {
    if (sides.busy) return;
    setDeletingSideChatId(id);
    setSelectedId(current => current === id ? undefined : current);
    try {
      if (await sides.remove(id)) setVisited(current => current.filter(value => value !== id));
    } catch (cause) {
      showToast(errorMessage(cause, t("posts.deleteUnconfirmed"), t));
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
    void sides.refresh();
  }, [activeChat?.id, activeChat?.chat.deleted, sides.refresh]);
  const navigationActions: SideChatActions & {
    activeTab: AppTab;
    onSelectTab: (value: AppTab) => void;
    onOpenSettings: () => void;
  } = {
    activeTab: tab,
    activeSideChatId: tab === "Chat" ? selectedId : undefined,
    onSelectTab: selectTab,
    sideChats: sides.items,
    unreadSideChatIds: sides.unreadIds,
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
    onGenerateSideChatTitle: generateSideChatTitle,
    onDeleteSideChat: removeChat,
    onOpenSettings: () => setSettingsOpen(true),
  };
  return (
    <AppShell
      wide={Platform.OS === "web" ? desktop : width >= 900}
      sidebar={desktop ? <DesktopSidebar {...navigationActions} /> : undefined}
      activeTab={tab}
      onTabChange={selectTab}
      menuOpen={drawerOpen}
      toastMessage={toastMessage}
      onOpenMenu={() => {
        Keyboard.dismiss();
        setMenuOpen(true);
      }}
      onCloseMenu={() => setMenuOpen(false)}
      drawer={
        <NavigationDrawer
          {...navigationActions}
          open={drawerOpen}
          onClose={() => setMenuOpen(false)}
          covered={settingsOpen}
        />
      }
      sheet={
        <>
          <SettingsSheet
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            onToast={showToast}
          />
          <AttachmentPreviewPanel file={attachmentPreview} onClose={() => setAttachmentPreview(undefined)} />
          <PostPreviewPanel post={postPreview} onClose={() => setPostPreview(undefined)} />
          <TaskExecutionPreviewPanel target={executionPreview} onClose={() => setExecutionPreview(undefined)} />
          <ArtifactPreviewPanel
            file={artifactPreview}
            onClose={() => setArtifactPreview(undefined)}
          />
        </>
      }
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
            inputRef={composerInput}
            draft={chat.draft}
            onChange={chat.setDraft}
            loading={chat.loading}
            busy={chat.busy}
            submitting={chat.submitting}
            onSend={(text) => void chat.send(text)}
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
      <TabPanels
        tab={tab}
        visited={visitedTabs}
        topInset={headerHeight + MESSAGE_GAP}
        bottomInset={desktop ? MESSAGE_GAP : footerHeight + MESSAGE_GAP}
        onArtifactPreview={setArtifactPreview}
        onPostPreview={setPostPreview}
        onPostDeleted={onPostDeleted}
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
  onPostPreview,
  onPostDeleted,
  onExecutionPreview,
  onToast,
}: {
  tab: AppTab;
  visited: readonly DataTab[];
  topInset: number;
  bottomInset: number;
  onArtifactPreview: (file: ArtifactEntry) => void;
  onPostPreview: (post: PostSummary) => void;
  onPostDeleted: (id: string) => void;
  onExecutionPreview: (target: TaskExecutionPreviewTarget) => void;
  onToast: (message: string, tone?: FeedbackTone) => void;
}) {
  const layout = { topInset, bottomInset, onToast };
  return <>
    {visited.includes("Posts") && <PostsTab {...layout} visible={tab === "Posts"} onPreview={onPostPreview}
      onDeleted={onPostDeleted} />}
    {visited.includes("Artifacts") && <ArtifactsTab {...layout} visible={tab === "Artifacts"} onPreview={onArtifactPreview} />}
    {visited.includes("Tasks") && <TasksTab {...layout} visible={tab === "Tasks"} onPreviewExecution={onExecutionPreview} />}
  </>;
}
