import type { GestureResponderEvent } from "react-native";
import { Settings, SquarePen } from "lucide-react-native";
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
  return (
    <View
      accessibilityViewIsModal={modal}
      style={[styles.panel, docked ? styles.docked : styles.sliding, { width }]}
      testID={docked ? "desktop-sidebar" : "navigation-drawer"}
    >
      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingTop: insets.top + 12 }]}
        showsVerticalScrollIndicator={false}
        style={styles.scroll}
        testID={docked ? "desktop-sidebar-scroll" : undefined}
      >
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

        {(mainAssistant || assistantError) ? <View style={styles.firstDivider} /> : null}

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

        <AssistantList {...sideChatActions} />
        <View style={styles.divider} />
        <SideChatList {...sideChatActions} />
      </ScrollView>

      <View style={styles.footer}>
        <IconButton
          hint={t("navigation.openSettings")}
          label={t("navigation.settings")}
          onPress={onOpenSettings}
        >
          <Settings size={20} strokeWidth={1.8} color={colors.text} />
        </IconButton>
        <IconButton
          hint={t("navigation.newSideChatHint")}
          label={t("navigation.newSideChat")}
          onPress={
            sideChatActions.onCreateSideChat && !sideChatActions.sideChatBusy
              ? () => void sideChatActions.onCreateSideChat?.()
              : undefined
          }
        >
          <SquarePen size={20} strokeWidth={1.8} color={colors.text} />
        </IconButton>
      </View>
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
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 12,
    paddingBottom: 16,
  },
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
  firstDivider: {
    height: 1,
    marginHorizontal: 10,
    marginVertical: 12,
    backgroundColor: colors.line,
  },
  divider: {
    height: 1,
    marginHorizontal: 10,
    marginVertical: 16,
    backgroundColor: colors.line,
  },
  empty: {
    paddingHorizontal: 10,
    paddingTop: 6,
    paddingBottom: 10,
    gap: 4,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: "500",
    color: colors.text,
  },
  emptyHint: {
    fontSize: 12,
    lineHeight: 18,
    color: colors.muted,
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 22,
  },
  });
}
