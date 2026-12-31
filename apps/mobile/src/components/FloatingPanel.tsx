import { X } from "lucide-react-native";
import { useEffect, useState, type ReactNode } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useWindowAdaptation } from "../adaptation";
import { IconButton } from "./IconButton";
import { AppScrollView } from "./AppScrollView";
import { motion, radii, useTheme, useThemeStyles, webLayout, type ThemeColors, type ThemeStateColors } from "../theme";

/** Shared elevated overlay; close from its button or by tapping the scrim. */
export function FloatingPanel({
  open,
  title,
  leading,
  onClose,
  closeLabel,
  children,
  footer,
  overlay,
  contentKey,
  testID,
  showScrollbar = false,
  scrollTestID,
  fixedContent = false,
}: {
  open: boolean;
  title?: string;
  leading?: ReactNode;
  onClose: () => void;
  closeLabel: string;
  children?: ReactNode;
  footer?: ReactNode;
  /** A same-size layer that covers the panel content without replacing it. */
  overlay?: ReactNode;
  /** Reset only the scrolling content when navigating inside the same panel. */
  contentKey?: string;
  testID?: string;
  /** Show the platform scrollbar for long panel content. */
  showScrollbar?: boolean;
  scrollTestID?: string;
  /** Use the available panel space without a scroll view. */
  fixedContent?: boolean;
}) {
  const { colors } = useTheme();
  const styles = useThemeStyles(createStyles);
  const { width, height, floatingPanelMode } = useWindowAdaptation();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const [mounted, setMounted] = useState(open);
  const progress = useSharedValue(0);
  const wide = floatingPanelMode === "centered";
  const gutter = Math.max(0, (width - webLayout.readingWidth) / 2);
  const topGap = Math.max(48, insets.top + 12);

  useEffect(() => {
    if (open) setMounted(true);
    progress.value = withTiming(
      open ? 1 : 0,
      {
        duration: reduceMotion ? 0 : open ? motion.drawerIn : motion.drawerOut,
        easing: open ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      },
      finished => {
        if (finished && !open) runOnJS(setMounted)(false);
      },
    );
  }, [open, progress, reduceMotion]);

  const panelStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: height * (1 - progress.value) }],
  }));
  const scrimStyle = useAnimatedStyle(() => ({ opacity: progress.value }));

  if (!mounted) return null;

  return (
    <View
      pointerEvents="auto"
      accessibilityViewIsModal={open}
      style={styles.overlay}
      testID={testID}
    >
      <Animated.View
        pointerEvents={open ? "auto" : "none"}
        style={[styles.scrim, scrimStyle]}
      >
        <Pressable accessibilityRole="button" accessibilityLabel={closeLabel}
          onPress={onClose} style={StyleSheet.absoluteFill} />
      </Animated.View>
      <Animated.View
        style={[
          styles.panel,
          { top: topGap, paddingBottom: insets.bottom },
          wide && { left: gutter, right: gutter },
          panelStyle,
        ]}
      >
        {overlay ? <View style={styles.panelOverlay}>{overlay}</View> : <>
          <View style={[styles.header, !title && styles.untitledHeader]}>
            {leading}
            {title ? <Text numberOfLines={1} style={styles.title}>{title}</Text> : null}
            <View style={styles.headerActions}>
              <IconButton label={closeLabel} onPress={onClose}>
                <X size={20} strokeWidth={1.8} color={colors.text} />
              </IconButton>
            </View>
          </View>
          {fixedContent ? <View style={styles.scroll}>{children}</View> : <AppScrollView
            style={styles.scroll}
            key={contentKey}
            testID={scrollTestID}
            contentContainerStyle={styles.body}
            showScrollbar={showScrollbar}
          >
            {children}
          </AppScrollView>}
          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </>}
      </Animated.View>
    </View>
  );
}

function createStyles(colors: ThemeColors, _stateColors: ThemeStateColors) {
  return StyleSheet.create({
  overlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 10,
  },
  scrim: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colors.scrim,
  },
  panel: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.panel,
    borderTopLeftRadius: radii.panel,
    borderTopRightRadius: radii.panel,
    overflow: "hidden",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 12,
  },
  untitledHeader: { justifyContent: "flex-end", paddingTop: 12, paddingBottom: 0 },
  title: {
    flex: 1,
    fontSize: 22,
    fontWeight: "600",
    color: colors.text,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  body: {
    flexGrow: 1,
    paddingBottom: 24,
  },
  scroll: { flex: 1 },
  footer: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 12, borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.panel },
  panelOverlay: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, zIndex: 20, elevation: 20 },
  });
}
