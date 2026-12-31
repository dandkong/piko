import type { AssistantAvatarId } from "../../../../../shared/assistants";
import { AssistantAvatar } from "./AssistantAvatar";
import { Menu } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
  useWindowDimensions,
} from "react-native";

import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import Animated from "react-native-reanimated";
import { useTranslation } from "../../i18n";
import { radii, useTheme, webLayout, useThemeStyles, type ThemeColors } from "../../theme";
import {
  EdgeFade,
  FOOTER_FADE_OVERHANG,
  HEADER_FADE_TAIL,
} from "../../components/EdgeFade";
import { IconButton } from "../../components/IconButton";
import { TactilePressable } from "../../components/TactilePressable";
import { FeedbackToast, type FeedbackToastMessage } from "../../components/FeedbackToast";
import { useDrawerTransition } from "./useDrawerTransition";

const identityLayout = {
  mascotSize: 50,
  paddingTop: 8,
  gap: 4,
  capsulePadding: 6,
  capsuleBorder: 1,
  statusGap: 1,
};

export function AppShell({
  children,
  composer,
  drawer,
  sidebar,
  sheet,
  menuOpen,
  onOpenMenu,
  onCloseMenu,
  wide,
  status,
  identity,
  onPressAvatar,
  toastMessage,
  footerHeight,
  onHeaderHeightChange,
  onFooterHeightChange,
}: {
  children: ReactNode;
  composer: ReactNode;
  drawer?: ReactNode;
  sidebar?: ReactNode;
  sheet?: ReactNode;
  menuOpen?: boolean;
  onOpenMenu?: () => void;
  onCloseMenu?: () => void;
  wide: boolean;
  status: string;
  identity?: { name: string; avatarId?: AssistantAvatarId };
  onPressAvatar?: () => void;
  toastMessage?: FeedbackToastMessage;
  footerHeight: number;
  onHeaderHeightChange: (height: number) => void;
  onFooterHeightChange: (height: number) => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [nameHeight, setNameHeight] = useState(0);
  // The top fade is based on the avatar and name, excluding the reserved status line.
  const idleHeaderHeight = insets.top + identityLayout.paddingTop + identityLayout.mascotSize
    + identityLayout.gap + 2 * (identityLayout.capsulePadding + identityLayout.capsuleBorder) + nameHeight;
  const desktop = !!sidebar;
  const horizontalPadding = 20;
  const transition = useDrawerTransition(!!menuOpen, width, desktop);
  return (
    <SafeAreaView
      style={[styles.safeArea, wide && styles.safeAreaWide]}
      edges={[]}
    >
      <View style={styles.keyboardArea}>
        <View style={[styles.shell, Platform.OS === "web" && styles.webShell, desktop && styles.desktopShell]}>
          {desktop ? <View style={styles.sidebarSlot}>{sidebar}</View> : null}
          {!desktop && transition.mounted && drawer}
          <Animated.View
            style={[styles.pushedSurface, desktop && styles.desktopSurface, transition.surfaceStyle]}
          >
            <View
              style={styles.pushedContent}
              accessibilityElementsHidden={!!menuOpen}
              importantForAccessibility={
                menuOpen ? "no-hide-descendants" : "auto"
              }
            >
              <View
                style={[
                  styles.content,
                  desktop && styles.desktopColumn,
                  { paddingHorizontal: horizontalPadding },
                ]}
              >
                {children}
              </View>
              <EdgeFade edge="top" height={idleHeaderHeight + HEADER_FADE_TAIL} />
              {composer && (
                <EdgeFade edge="bottom" height={footerHeight + FOOTER_FADE_OVERHANG} />
              )}
              <AgentHeader
                topInset={insets.top}
                status={status}
                identity={identity}
                onPressAvatar={onPressAvatar}
                onNameHeightChange={setNameHeight}
                menuOpen={!!menuOpen}
                onOpenMenu={desktop ? undefined : onOpenMenu}
                onHeightChange={(height) =>
                  onHeaderHeightChange(height + insets.top)
                }
              />
              {composer && (
                <View
                  testID="chat-footer-overlay"
                  pointerEvents="box-none"
                  onLayout={({ nativeEvent: { layout } }) =>
                    onFooterHeightChange(layout.height)
                  }
                  style={[styles.footer, { paddingBottom: Math.max(desktop ? 20 : 12, insets.bottom) }]}
                >
                  <View style={[desktop && styles.desktopColumn, { paddingHorizontal: horizontalPadding }]}>
                    {composer}
                  </View>
                </View>
              )}
            </View>
            {!!menuOpen && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("navigation.close")}
                onPress={onCloseMenu}
                style={styles.closePushedSurface}
                testID="navigation-drawer-close-surface"
              />
            )}
          </Animated.View>
          {sheet}
          {toastMessage ? <FeedbackToast feedback={toastMessage} top={insets.top + 78} /> : null}
        </View>
      </View>
    </SafeAreaView>
  );
}

function AgentHeader({
  topInset,
  status,
  identity,
  onPressAvatar,
  menuOpen,
  onOpenMenu,
  onNameHeightChange,
  onHeightChange,
}: {
  topInset: number;
  status: string;
  identity?: { name: string; avatarId?: AssistantAvatarId };
  onPressAvatar?: () => void;
  menuOpen: boolean;
  onOpenMenu?: () => void;
  onNameHeightChange: (height: number) => void;
  onHeightChange: (height: number) => void;
}) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const styles = useStyles();
  const [avatarHovered, setAvatarHovered] = useState(false);
  const hoverRingStyle = Platform.OS === "web" && avatarHovered
    ? ({ boxShadow: `0 0 0 2px ${colors.canvas}, 0 0 0 3.5px ${colors.lineStrong}` } as unknown as ViewStyle)
    : undefined;
  return (
    <View
      testID="chat-header-overlay"
      pointerEvents="box-none"
      onLayout={({ nativeEvent: { layout } }) => onHeightChange(layout.height)}
      style={[styles.header, { top: topInset }]}
    >
      {onOpenMenu && (
        <IconButton
          accessibilityState={{ expanded: menuOpen }}
          label={t("navigation.open")}
          onPress={onOpenMenu}
          style={styles.headerButton}
        >
          <Menu size={20} strokeWidth={1.8} color={colors.text} />
        </IconButton>
      )}
      {identity ? (
        <View pointerEvents="box-none" style={styles.identity}>
          {onPressAvatar ? (
            <TactilePressable
              accessibilityRole="button"
              accessibilityLabel={t("assistant.openProfile", { name: identity.name })}
              onPress={onPressAvatar}
              variant="plain"
              stateFill={false}
              scaleTo={0.94}
              faceStyle={styles.avatarFace}
              testID="chat-identity-avatar"
            >
              <View
                onPointerEnter={() => setAvatarHovered(true)}
                onPointerLeave={() => setAvatarHovered(false)}
                style={[styles.avatarRing, hoverRingStyle]}
              >
                <AssistantAvatar avatarId={identity.avatarId} size={identityLayout.mascotSize} />
              </View>
            </TactilePressable>
          ) : (
            <AssistantAvatar avatarId={identity.avatarId} size={identityLayout.mascotSize} />
          )}
          <View pointerEvents="none" style={styles.identitySlot}>
            <View testID="chat-identity-capsule" style={styles.identityCapsule}>
              <Text testID="chat-identity-name" numberOfLines={1} style={styles.name} onLayout={({ nativeEvent }) => onNameHeightChange(nativeEvent.layout.height)}>{identity.name}</Text>
              {!!status && <Text
                testID="chat-activity-status"
                numberOfLines={1}
                accessibilityLiveRegion="polite"
                style={styles.status}
              >
                {status}
              </Text>}
            </View>
            {/* Reserve the extra line outside the pill so the idle pill stays compact. */}
            {!status && <Text aria-hidden numberOfLines={1} style={styles.status}>{"\u00a0"}</Text>}
          </View>
        </View>
      ) : null}
    </View>
  );
}

function useStyles() {
  return useThemeStyles(createStyles);
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  /** Native wide windows still use the compact shell. */
  safeAreaWide: {
    backgroundColor: colors.desk,
  },
  shell: {
    flex: 1,
    minHeight: 0,
    position: "relative",
    width: "100%",
    maxWidth: 760,
    alignSelf: "center",
    overflow: "hidden",
  },
  webShell: { maxWidth: webLayout.readingWidth },
  desktopShell: { maxWidth: "100%" },
  sidebarSlot: { position: "absolute", top: 0, bottom: 0, left: 0 },
  desktopSurface: { left: webLayout.sidebarWidth },
  desktopColumn: { width: "100%", maxWidth: webLayout.readingWidth, alignSelf: "center" },
  pushedSurface: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 1,
    backgroundColor: colors.canvas,
  },
  pushedContent: {
    flex: 1,
    minHeight: 0,
    backgroundColor: colors.canvas,
  },
  closePushedSurface: {
    ...StyleSheet.absoluteFill,
  },
  keyboardArea: {
    flex: 1,
    minHeight: 0,
  },
  content: {
    flex: 1,
    minHeight: 0,
  },
  header: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 2,
    paddingHorizontal: 20,
  },
  footer: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    zIndex: 2,
  },
  identity: {
    alignItems: "center",
    alignSelf: "center",
    width: "70%",
    gap: identityLayout.gap,
    paddingTop: identityLayout.paddingTop,
  },
  avatarFace: {
    borderRadius: identityLayout.mascotSize / 2,
  },
  avatarRing: {
    borderRadius: identityLayout.mascotSize / 2,
  },
  identitySlot: {
    alignItems: "center",
    maxWidth: "100%",
    gap: identityLayout.statusGap,
  },
  identityCapsule: {
    alignItems: "center",
    maxWidth: "100%",
    paddingHorizontal: 14,
    paddingVertical: identityLayout.capsulePadding,
    gap: identityLayout.statusGap,
    borderRadius: radii.pill,
    backgroundColor: colors.card,
    borderWidth: identityLayout.capsuleBorder,
    borderColor: colors.line,
  },
  name: {
    fontSize: 16,
    fontWeight: "600",
    color: colors.text,
    letterSpacing: -0.4,
  },
  status: {
    fontSize: 11,
    lineHeight: 15,
    includeFontPadding: false,
    color: colors.muted,
  },
  headerButton: {
    position: "absolute",
    left: 20,
    top: 16,
  },
  });
}
