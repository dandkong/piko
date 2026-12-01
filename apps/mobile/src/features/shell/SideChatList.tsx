import { Trash2, MoreVertical, Pencil, RefreshCw } from "lucide-react-native";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import { Modal, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { DEFAULT_SIDE_CHAT_TITLE, SIDE_CHAT_TITLE_LIMIT, type SideChat } from "../../../../../shared/side-chats";
import { ConfirmationDialogContent } from "../../components/ConfirmationDialog";
import { TextInputDialogContent } from "../../components/TextInputDialog";
import { AnchoredMenuContent } from "../../components/AnchoredMenu";
import { rowMenuStatus, rowMenuTrigger, TactileListRow } from "../../components/TactileListRow";
import { TactilePressable } from "../../components/TactilePressable";
import { useDismissOnBack } from "../../hooks/useDismissOnBack";
import { controlSizes, radii, useTheme, useThemeStyles, type ThemeColors, type ThemeStateColors } from "../../theme";
import { ErrorNotice } from "../../components/ErrorNotice";
import { useTranslation } from "../../i18n";

export type SideChatActions = {
  sideChats?: SideChat[]; unreadSideChatIds?: ReadonlySet<string>; activeSideChatId?: string; deletingSideChatId?: string; sideChatBusy?: boolean; sideChatLoading?: boolean; sideChatError?: string;
  onRefreshSideChats?: () => void; onSelectSideChat?: (id: string) => void;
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
      const status = pending ? undefined : chat.busy ? "running" : unreadSideChatIds?.has(chat.id) ? "unread" : undefined;
      const label = t("side.open", { title });
      return <TactileListRow key={chat.id} surfaceVariant="compact" selected={active} style={styles.row}>
        <TactilePressable accessibilityRole="button" accessibilityLabel={status ? `${label} · ${t(status === "running" ? "side.running" : "side.unread")}` : label} accessibilityState={{ selected: active }}
          disabled={pending} onPress={() => onSelectSideChat?.(chat.id)} variant="plain" selected={active} stateFill={false} scaleTo={1}
          style={styles.titleHit} faceStyle={styles.titleRow} testID={`side-chat-${chat.id}`}>
          <Text numberOfLines={1} style={[styles.text, styles.titleText]}>{title}</Text>
        </TactilePressable>
        <View style={styles.trailing}>
          <View {...rowMenuStatus} pointerEvents="none" style={styles.statusSlot}>
            {status === "running" ? <RunningDot color={colors.muted} /> : status === "unread" ?
              <View testID="side-chat-unread-dot" style={[dotStyle, { backgroundColor: colors.blueDark }]} /> : null}
          </View>
          <View {...rowMenuTrigger} collapsable={false} style={styles.menuSlot} ref={node => { if (node) anchors.current.set(chat.id, node); else anchors.current.delete(chat.id); }}>
            <TactilePressable accessibilityRole="button" accessibilityLabel={t("side.menu", { title })} accessibilityHint={t("side.menuHint")}
              accessibilityState={{ expanded: menu?.chat.id === chat.id }} disabled={pending} testID="side-chat-menu-button"
              onPress={() => openMenu(chat)} scaleTo={0.94} stateFill={false} style={styles.menuHit} faceStyle={styles.menuFace} variant="plain">
              <MoreVertical size={20} strokeWidth={1.8} color={colors.muted} />
            </TactilePressable>
          </View>
        </View>
      </TactileListRow>;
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
const dotStyle = { width: 7, height: 7, borderRadius: 4, flexShrink: 0 } as const;

function RunningDot({ color }: { color: string }) {
  const opacity = useSharedValue(1);
  useEffect(() => {
    opacity.value = withRepeat(withTiming(0.35, { duration: 725 }), -1, true);
    return () => { cancelAnimation(opacity); };
  }, [opacity]);
  const animated = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return <Animated.View testID="side-chat-running-dot" style={[dotStyle, { backgroundColor: color }, animated]} />;
}

function createStyles(colors: ThemeColors, _stateColors: ThemeStateColors) {
  return StyleSheet.create({
  list: { gap: 2 }, row: { minHeight: 44, flexDirection: "row", alignItems: "stretch", gap: 0 },
  titleHit: { flex: 1, minWidth: 0, alignSelf: "stretch" },
  titleRow: { flex: 1, alignSelf: "stretch", minHeight: 44, paddingLeft: 10, paddingRight: 2, flexDirection: "row", gap: 4, alignItems: "center", borderRadius: radii.control },
  trailing: { flexDirection: "row", alignItems: "stretch" },
  statusSlot: { width: 14, flexShrink: 0, alignItems: "center", justifyContent: "center" },
  titleText: { flex: 1, minWidth: 0 },
  menuSlot: { width: controlSizes.sm, alignItems: "center", justifyContent: "center" },
  menuHit: { flex: 1, alignSelf: "stretch", alignItems: "center", justifyContent: "center" },
  menuFace: { width: controlSizes.sm, height: controlSizes.sm, alignSelf: "center", borderRadius: controlSizes.sm / 2, alignItems: "center", justifyContent: "center" },
  text: { color: colors.text, fontSize: 15 }, muted: { color: colors.muted, fontSize: 13 }, error: { color: colors.danger, fontSize: 13, padding: 12 },
  });
}
