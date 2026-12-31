import type { GestureResponderEvent } from "react-native";
import { Plus, Settings } from "lucide-react-native";
import {
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useDismissOnBack } from "../../hooks/useDismissOnBack";
import { useTranslation } from "../../i18n";
import { navigation, type AppTab } from "../../navigation";
import { drawerLayout, radii, useTheme, useThemeStyles, type ThemeColors, type ThemeStateColors, webLayout } from "../../theme";
import { IconButton } from "../../components/IconButton";
import { ErrorNotice } from "../../components/ErrorNotice";
import { TactilePressable } from "../../components/TactilePressable";
import { DEFAULT_ASSISTANT_AVATAR, MAIN_ASSISTANT } from "../../../../../shared/assistants";
import { AssistantNavRow } from "./ConversationNavRow";
import { SideChatList, type SideChatActions } from "./SideChatList";
import { AssistantList, type AssistantActions } from "./Assistants";

type NavigationPanelProps = SideChatActions & AssistantActions & {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab, event?: GestureResponderEvent) => void;
  onOpenSettings?: () => void;
};


/** Underlay navigation layer: the app surface moves aside to reveal tabs and side chats. */
export function NavigationDrawer({
  open,
  onClose,
  covered = false,
  ...panelProps
}: NavigationPanelProps & {
  open: boolean;
  onClose: () => void;
  /** A layer above (settings) owns input and back handling while it is open. */
  covered?: boolean;
}) {
  const styles = useThemeStyles(createStyles);
  const { width } = useWindowDimensions();
  const panelWidth = Math.min(
    drawerLayout.maxWidth,
    width * drawerLayout.widthRatio,
  );
  useDismissOnBack(open && !covered, onClose);

  return (
    <View
      pointerEvents={open && !covered ? "auto" : "none"}
      style={styles.underlay}
      accessibilityElementsHidden={!open || covered}
      importantForAccessibility={
        open && !covered ? "auto" : "no-hide-descendants"
      }
    >
      <NavigationPanel {...panelProps} width={panelWidth} modal={open && !covered} />
    </View>
  );
}

export function DesktopSidebar(props: NavigationPanelProps) {
  return <NavigationPanel {...props} width={webLayout.sidebarWidth} docked />;
}

function NavigationPanel({
  activeTab,
  onSelectTab,
  onOpenSettings,
  width,
  modal,
  docked = false,
  ...sideChatActions
}: NavigationPanelProps & { width: number; modal?: boolean; docked?: boolean }) {
  const { colors } = useTheme();
  const { t, language } = useTranslation();
  const styles = useThemeStyles(createStyles);
  const insets = useSafeAreaInsets();
  const { mainAssistant, mainUnread, assistantError, onRefreshAssistants } = sideChatActions;
  const mainActive = activeTab === "Chat" && !sideChatActions.activeSideChatId && !sideChatActions.activeAssistantId;
  const { height } = useWindowDimensions();
  // In short windows let the page links scroll too, so the conversation list stays usable.
  const scrollFooter = height - insets.top - insets.bottom < 400;
  const footer = (
    <View style={[styles.footer, { paddingBottom: Math.max(12, insets.bottom) }]}>
      <View style={styles.divider} />
      <View style={styles.tabList}>
        {navigation.filter(item => item.label !== "Chat").map(({ label, title, icon: Icon, hint }) => {
          const active = label === activeTab;
          return (
            <TactilePressable
              key={label}
              accessibilityRole="tab"
              accessibilityLabel={t(title)}
              accessibilityHint={t(hint)}
              accessibilityState={{ selected: active }}
              onPress={event => onSelectTab(label, event)}
              scaleTo={1}
              selected={active}
              style={styles.tabRowHit}
              faceStyle={styles.tabRow}
              testID={`drawer-tab-${label}`}
              variant="plain"
            >
              <Icon size={22} strokeWidth={1.8} color={colors.text} />
              <Text
                style={[styles.tabLabel, active && styles.tabLabelActive]}
              >
                {t(title)}
              </Text>
            </TactilePressable>
          );
        })}
      </View>
      <View style={styles.divider} />
      <TactilePressable
        accessibilityRole="button"
        accessibilityLabel={t("navigation.settings")}
        accessibilityHint={t("navigation.openSettings")}
        onPress={onOpenSettings}
        scaleTo={1}
        style={styles.tabRowHit}
        faceStyle={styles.tabRow}
        testID="drawer-settings"
      >
        <Settings size={22} strokeWidth={1.8} color={colors.text} />
        <Text style={styles.tabLabel}>{t("navigation.settings")}</Text>
      </TactilePressable>
    </View>
  );
  return (
    <View
      accessibilityViewIsModal={modal}
      style={[styles.panel, docked ? styles.docked : styles.sliding, { width, paddingTop: insets.top + 12 }]}
      testID={docked ? "desktop-sidebar" : "navigation-drawer"}
    >
      <View style={styles.header}>
        {mainAssistant ? (
          <AssistantNavRow
            title={mainAssistant.name}
            avatarId={mainAssistant.avatarId ?? DEFAULT_ASSISTANT_AVATAR}
            primary
            selected={mainActive}
            busy={mainAssistant.busy}
            unread={mainUnread}
            statusTestID="main-assistant"
            label={t("assistant.openChat", { name: mainAssistant.name })}
            avatarLabel={t("assistant.openProfile", { name: mainAssistant.name })}
            onPress={event => onSelectTab("Chat", event)}
            onAvatarPress={() => sideChatActions.onEditAssistant(MAIN_ASSISTANT.id)}
            testID="drawer-tab-Chat"
            avatarTestID="main-assistant-avatar"
          />
        ) : assistantError ? (
          <ErrorNotice
            message={assistantError}
            actionLabel={language === "zh-CN" ? "重新加载" : "Reload"}
            onAction={onRefreshAssistants}
            testID="main-assistant-error"
          />
        ) : null}
      </View>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        style={styles.scroll}
        testID={docked ? "desktop-sidebar-scroll" : undefined}
      >
        <View style={styles.conversations}>
          <ConversationHeading
            title={t("assistant.title")}
            label={t("assistant.new")}
            onPress={sideChatActions.onCreateAssistant}
            testID="assistant-create-button"
          />
          <AssistantList {...sideChatActions} />
          <ConversationHeading
            separated
            title={t("side.title")}
            label={t("navigation.newSideChat")}
            hint={t("navigation.newSideChatHint")}
            onPress={sideChatActions.sideChatBusy ? undefined : sideChatActions.onCreateSideChat}
            testID="side-chat-create-button"
          />
          <SideChatList {...sideChatActions} />
        </View>
        {scrollFooter && footer}
      </ScrollView>
      {!scrollFooter && footer}
    </View>
  );
}

function ConversationHeading({ title, label, hint, onPress, testID, separated }: {
  title: string;
  label: string;
  hint?: string;
  separated?: boolean;
  onPress?: () => void;
  testID: string;
}) {
  const { colors } = useTheme();
  const styles = useThemeStyles(createStyles);
  return (
    <View style={[styles.heading, separated && styles.nextHeading]}>
      <Text style={styles.headingTitle}>{title}</Text>
      <IconButton label={label} hint={hint} onPress={onPress} variant="plain" size="sm" testID={testID}>
        <Plus size={19} strokeWidth={1.8} color={colors.text} />
      </IconButton>
    </View>
  );
}

function createStyles(colors: ThemeColors, _stateColors: ThemeStateColors) {
  return StyleSheet.create({
  underlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 0,
  },
  docked: { flex: 1, minHeight: 0 },
  sliding: { position: "absolute", left: 0, top: 0, bottom: 0 },
  panel: {
    backgroundColor: colors.canvas,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: colors.drawerEdge,
  },
  header: { paddingHorizontal: 12, paddingBottom: 8 },
  scroll: { flex: 1, minHeight: 0 },
  scrollContent: { flexGrow: 1 },
  conversations: { flexGrow: 1, gap: 2, paddingHorizontal: 12, paddingBottom: 8 },
  heading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingLeft: 10,
    paddingRight: 4,
  },
  nextHeading: { marginTop: 12 },
  headingTitle: { color: colors.muted, fontSize: 14 },
  footer: { paddingHorizontal: 12, gap: 6 },
  tabList: {
    gap: 2,
  },
  tabRowHit: {
    width: "100%",
  },
  tabRow: {
    width: "100%",
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-start",
    gap: 14,
    paddingHorizontal: 14,
    borderRadius: radii.control,
  },
  tabLabel: {
    fontSize: 17,
    fontWeight: "500",
    letterSpacing: -0.2,
    color: colors.text,
  },
  tabLabelActive: {
    fontWeight: "600",
  },
  divider: {
    height: 1,
    marginHorizontal: 10,
    backgroundColor: colors.line,
  },
  });
}
