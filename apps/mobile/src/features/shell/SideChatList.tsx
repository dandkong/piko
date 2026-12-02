import type { GestureResponderEvent } from "react-native";
import { Trash2, Pencil, RefreshCw } from "lucide-react-native";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Modal, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { DEFAULT_SIDE_CHAT_TITLE, SIDE_CHAT_TITLE_LIMIT, type SideChat } from "../../../../../shared/side-chats";
import { ConfirmationDialogContent } from "../../components/ConfirmationDialog";
import { TextInputDialogContent } from "../../components/TextInputDialog";
import { AnchoredMenuContent } from "../../components/AnchoredMenu";
import { ConversationNavRow } from "./ConversationNavRow";
import { useDismissOnBack } from "../../hooks/useDismissOnBack";
import { useTheme, useThemeStyles, type ThemeColors, type ThemeStateColors } from "../../theme";
import { ErrorNotice } from "../../components/ErrorNotice";
import { useTranslation } from "../../i18n";

export type SideChatActions = {
  sideChats?: SideChat[]; unreadSideChatIds?: ReadonlySet<string>; activeSideChatId?: string; deletingSideChatId?: string; sideChatBusy?: boolean; sideChatLoading?: boolean; sideChatError?: string;
  onRefreshSideChats?: () => void; onSelectSideChat?: (id: string, event?: GestureResponderEvent) => void;
  onCreateSideChat?: () => Promise<void>;
  onRenameSideChat?: (id: string, title: string) => Promise<void>;
  onGenerateSideChatTitle?: (id: string) => Promise<boolean>;
  onDeleteSideChat?: (id: string) => Promise<void>;
};
export function SideChatList({ sideChats = [], unreadSideChatIds, activeSideChatId, deletingSideChatId, sideChatBusy, sideChatLoading, sideChatError,
  onRefreshSideChats, onSelectSideChat, onRenameSideChat, onGenerateSideChatTitle, onDeleteSideChat }: SideChatActions) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const styles = useThemeStyles(createStyles);
  const [menu, setMenu] = useState<{ chat: SideChat; left: number; top: number }>();
  const [deleting, setDeleting] = useState<SideChat>();
  const [rename, setRename] = useState<{ id: string; title: string; busy?: boolean; error?: string }>();
  const anchors = useRef(new Map<string, ComponentRef<typeof View>>());
  const { width, height } = useWindowDimensions();
  const visible = sideChats;
  useDismissOnBack(
    !!menu,
    () => {
      setMenu(undefined);
    },
    { capture: true },
  );
  useEffect(() => { setMenu(undefined); }, [width, height]);
  const dismiss = () => { setMenu(undefined); setDeleting(undefined); setRename(undefined); };
  const saveTitle = async () => {
    if (!rename || rename.busy || !rename.title.trim() || !onRenameSideChat) return;
    setRename({ ...rename, busy: true, error: undefined });
    try {
      await onRenameSideChat(rename.id, rename.title.trim());
      setRename(undefined);
    } catch {
      setRename({ ...rename, busy: false, error: t("side.renameFailed") });
    }
  };
  const remove = () => {
    if (!deleting || sideChatBusy || !onDeleteSideChat) return;
    setDeleting(undefined);
    void onDeleteSideChat(deleting.id);
  };
  const openMenu = (chat: SideChat) => anchors.current.get(chat.id)?.measureInWindow((x, y, w, h) => {
    setMenu({ chat, left: Math.max(10, Math.min(width - 186, x + w - 176)), top: Math.max(10, Math.min(height - 132, y + h + 4)) });
  });
  return <View style={styles.list}>
    {sideChatError ? <ErrorNotice message={sideChatError} actionLabel={t("side.reload")} onAction={onRefreshSideChats}
      busy={sideChatBusy || sideChatLoading} testID="side-chat-load-error" /> : null}
    {!visible.length && !sideChatError && !sideChatLoading && <Text style={[styles.muted, { padding: 12 }]}>{t("side.empty")}</Text>}
    {visible.map(chat => {
      const title = chat.title.trim() || DEFAULT_SIDE_CHAT_TITLE;
      const pending = deletingSideChatId === chat.id;
      const active = activeSideChatId === chat.id;
      const label = t("side.open", { title });
      return <ConversationNavRow key={chat.id} title={title} selected={active} disabled={pending}
        label={label}
        onPress={event => onSelectSideChat?.(chat.id, event)} testID={`side-chat-${chat.id}`}
        busy={chat.busy} unread={unreadSideChatIds?.has(chat.id)} statusTestID="side-chat"
        menuRef={node => { if (node) anchors.current.set(chat.id, node); else anchors.current.delete(chat.id); }}
        menuLabel={t("side.menu", { title })} menuHint={t("side.menuHint")} menuOpen={menu?.chat.id === chat.id}
        menuTestID="side-chat-menu-button" onMenu={() => openMenu(chat)} />;
    })}
    <Modal transparent visible={!!menu || !!deleting || !!rename} animationType="fade" onRequestClose={() => { if (!deleting && !rename?.busy) dismiss(); }}>
      {rename ? <TextInputDialogContent
        title={t("side.rename")}
        value={rename.title}
        onChangeText={title => setRename({ ...rename, title, error: undefined })}
        onConfirm={() => void saveTitle()}
        onCancel={dismiss}
        busy={rename.busy}
        error={rename.error}
        placeholder={DEFAULT_SIDE_CHAT_TITLE}
        maxLength={SIDE_CHAT_TITLE_LIMIT}
        testID="side-chat-rename-dialog"
      /> : deleting ? <ConfirmationDialogContent
        title={t("tasks.deleteTitle", { title: deleting.title.trim() || DEFAULT_SIDE_CHAT_TITLE })}
        message={t("side.deleteMessage")}
        onCancel={dismiss}
        onConfirm={remove}
        busy={!!sideChatBusy}
        testID="side-chat-delete-dialog"
      /> : menu ? <AnchoredMenuContent
        left={menu.left}
        top={menu.top}
        width={176}
        closeLabel={t("side.closeMenu")}
        onClose={dismiss}
        testID="side-chat-menu"
        actions={[
          {
            id: "rename",
            label: t("side.rename"),
            accessibilityLabel: t("side.rename"),
            icon: <Pencil size={18} strokeWidth={1.8} color={colors.text} />,
            disabled: !onRenameSideChat,
            onPress: () => { setRename({ id: menu.chat.id, title: menu.chat.title }); setMenu(undefined); },
          },
          {
            id: "generate-title",
            label: t("side.generateTitle"),
            accessibilityLabel: t("side.generateTitleLabel"),
            icon: <RefreshCw size={18} strokeWidth={1.8} color={colors.text} />,
            onPress: () => { const id = menu.chat.id; setMenu(undefined); void onGenerateSideChatTitle?.(id); },
          },
          {
            id: "delete",
            label: t("common.delete"),
            accessibilityLabel: t("side.delete"),
            icon: <Trash2 size={18} strokeWidth={1.8} color={colors.danger} />,
            destructive: true,
            disabled: !!sideChatBusy,
            onPress: () => { setDeleting(menu.chat); setMenu(undefined); },
          },
        ]}
      /> : null}
    </Modal>
  </View>;
}
function createStyles(colors: ThemeColors, _stateColors: ThemeStateColors) {
  return StyleSheet.create({
  list: { gap: 2 },
  muted: { color: colors.muted, fontSize: 13 },
  });
}
