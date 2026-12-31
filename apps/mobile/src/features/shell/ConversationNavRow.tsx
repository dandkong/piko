import type { AssistantAvatarId } from "../../../../../shared/assistants";
import { AssistantAvatar } from "./AssistantAvatar";
import { useEffect, useState, type ComponentRef, type Ref } from "react";
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import { MoreVertical } from "lucide-react-native";
import { Platform, StyleSheet, Text, View, type GestureResponderEvent, type ViewStyle } from "react-native";
import { rowMenuStatus, rowMenuTrigger, TactileListRow } from "../../components/TactileListRow";
import { TactilePressable } from "../../components/TactilePressable";
import { useTranslation } from "../../i18n";
import { controlSizes, radii, useTheme, useThemeStyles, type ThemeColors, type ThemeStateColors } from "../../theme";

export function AssistantNavRow({
  title,
  avatarId,
  primary = false,
  selected,
  disabled,
  busy,
  unread,
  label,
  avatarLabel,
  onPress,
  onAvatarPress,
  testID,
  avatarTestID,
  statusTestID,
}: {
  title: string;
  avatarId: AssistantAvatarId;
  primary?: boolean;
  selected: boolean;
  disabled?: boolean;
  busy?: boolean;
  unread?: boolean;
  label: string;
  avatarLabel: string;
  onPress: (event?: GestureResponderEvent) => void;
  onAvatarPress: () => void;
  testID: string;
  avatarTestID?: string;
  statusTestID?: string;
}) {
  const styles = useThemeStyles(createStyles);
  const { colors } = useTheme();
  const { t } = useTranslation();
  const [avatarHovered, setAvatarHovered] = useState(false);
  const status = disabled ? undefined : busy ? "running" : unread ? "unread" : undefined;
  const hoverRingStyle = Platform.OS === "web" && avatarHovered
    ? ({ boxShadow: `0 0 0 2px ${colors.panel}, 0 0 0 3.5px ${colors.lineStrong}` } as unknown as ViewStyle)
    : undefined;
  return (
    <TactileListRow
      surfaceVariant="compact"
      selected={selected}
      disabled={disabled}
      style={[styles.assistantRow, primary && styles.primaryRow]}
    >
      <TactilePressable
        accessibilityRole="button"
        accessibilityLabel={avatarLabel}
        disabled={disabled}
        onPress={onAvatarPress}
        variant="plain"
        stateFill={false}
        scaleTo={0.94}
        style={styles.avatarHit}
        faceStyle={[styles.avatarFace, primary && styles.primaryAvatarFace]}
        testID={avatarTestID}
      >
        <View
          onPointerEnter={() => { if (!disabled) setAvatarHovered(true); }}
          onPointerLeave={() => setAvatarHovered(false)}
          style={[styles.avatarRing, hoverRingStyle]}
        >
          <AssistantAvatar avatarId={avatarId} size={32} />
        </View>
      </TactilePressable>
      <TactilePressable
        accessibilityRole="button"
        accessibilityLabel={status ? `${label} · ${t(`conversation.${status}`)}` : label}
        accessibilityState={{ selected }}
        disabled={disabled}
        onPress={onPress}
        variant="plain"
        selected={selected}
        stateFill={false}
        scaleTo={1}
        style={styles.titleHit}
        faceStyle={[styles.assistantNameFace, primary && styles.primaryNameFace]}
        testID={testID}
      >
        <Text numberOfLines={1} style={[styles.titleText, primary && styles.primaryTitleText]}>{title}</Text>
        {status && statusTestID ? (
          <View pointerEvents="none" style={styles.assistantStatusSlot}>
            {status === "running"
              ? <RunningDot color={colors.muted} testID={`${statusTestID}-running-dot`} />
              : <View testID={`${statusTestID}-unread-dot`} style={[dotStyle, { backgroundColor: colors.blueDark }]} />}
          </View>
        ) : null}
      </TactilePressable>
    </TactileListRow>
  );
}

export function ConversationNavRow({ title, label, selected, disabled, onPress, testID, busy, unread, statusTestID, menuRef, menuLabel, menuHint, menuOpen, menuTestID, onMenu }: {
  title: string; label: string; selected: boolean; disabled?: boolean;
  onPress: (event?: GestureResponderEvent) => void; testID: string; busy?: boolean; unread?: boolean; statusTestID: string; menuRef?: Ref<ComponentRef<typeof View>>;
  menuLabel: string; menuHint?: string; menuOpen?: boolean; menuTestID?: string; onMenu: () => void;
}) {
  const styles = useThemeStyles(createStyles);
  const { colors } = useTheme();
  const { t } = useTranslation();
  const status = disabled ? undefined : busy ? "running" : unread ? "unread" : undefined;
  return <TactileListRow surfaceVariant="compact" selected={selected} style={styles.row}>
    <TactilePressable accessibilityRole="button" accessibilityLabel={status ? `${label} · ${t(`conversation.${status}`)}` : label} accessibilityState={{ selected }}
      disabled={disabled} onPress={onPress} variant="plain" selected={selected} stateFill={false} scaleTo={1}
      style={styles.titleHit} faceStyle={styles.titleRow} testID={testID}>
      <Text numberOfLines={1} style={styles.titleText}>{title}</Text>
    </TactilePressable>
    <View style={styles.trailing}>
      <View {...rowMenuStatus} pointerEvents="none" style={styles.statusSlot}>{status === "running" ? <RunningDot color={colors.muted} testID={`${statusTestID}-running-dot`} /> :
        status === "unread" ? <View testID={`${statusTestID}-unread-dot`} style={[dotStyle, { backgroundColor: colors.blueDark }]} /> : null}</View>
      <View {...rowMenuTrigger} collapsable={false} style={styles.menuSlot} ref={menuRef}>
        <TactilePressable accessibilityRole="button" accessibilityLabel={menuLabel} accessibilityHint={menuHint}
          accessibilityState={{ expanded: !!menuOpen }} disabled={disabled} testID={menuTestID}
          onPress={onMenu} scaleTo={0.94} stateFill={false} style={styles.menuHit} faceStyle={styles.menuFace} variant="plain">
          <MoreVertical size={20} strokeWidth={1.8} color={colors.muted} />
        </TactilePressable>
      </View>
    </View>
  </TactileListRow>;
}

const dotStyle = { width: 7, height: 7, borderRadius: 4, flexShrink: 0 } as const;

function RunningDot({ color, testID }: { color: string; testID: string }) {
  const opacity = useSharedValue(1);
  useEffect(() => {
    opacity.value = withRepeat(withTiming(0.35, { duration: 725 }), -1, true);
    return () => { cancelAnimation(opacity); };
  }, [opacity]);
  const animated = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return <Animated.View testID={testID} style={[dotStyle, { backgroundColor: color }, animated]} />;
}

const createStyles = (colors: ThemeColors, _stateColors: ThemeStateColors) => StyleSheet.create({
  row: { minHeight: 44, flexDirection: "row", alignItems: "stretch", gap: 0 },
  titleHit: { flex: 1, minWidth: 0, alignSelf: "stretch" },
  titleRow: { flex: 1, alignSelf: "stretch", minHeight: 44, paddingLeft: 10, paddingRight: 2, flexDirection: "row", gap: 4, alignItems: "center", borderRadius: radii.control },
  assistantRow: { minHeight: 48, flexDirection: "row", alignItems: "stretch", gap: 0 },
  primaryRow: { minHeight: 50 },
  avatarHit: { justifyContent: "center" },
  avatarFace: { minHeight: 48, paddingLeft: 10, paddingRight: 4, alignItems: "center", justifyContent: "center", borderRadius: radii.control },
  primaryAvatarFace: { minHeight: 50 },
  avatarRing: { borderRadius: 16 },
  assistantNameFace: { flex: 1, alignSelf: "stretch", minHeight: 48, paddingLeft: 4, paddingRight: 12, flexDirection: "row", gap: 8, alignItems: "center", borderRadius: radii.control },
  primaryNameFace: { minHeight: 50 },
  assistantStatusSlot: { width: 14, flexShrink: 0, alignItems: "center", justifyContent: "center" },
  titleText: { flex: 1, minWidth: 0, color: colors.text, fontSize: 15 },
  primaryTitleText: { fontSize: 17, fontWeight: "600", letterSpacing: -0.2 },
  trailing: { flexDirection: "row", alignItems: "stretch" },
  statusSlot: { width: 14, flexShrink: 0, alignItems: "center", justifyContent: "center" },
  menuSlot: { width: controlSizes.sm, alignItems: "center", justifyContent: "center" },
  menuHit: { flex: 1, alignSelf: "stretch", alignItems: "center", justifyContent: "center" },
  menuFace: { width: controlSizes.sm, height: controlSizes.sm, alignSelf: "center", borderRadius: controlSizes.sm / 2, alignItems: "center", justifyContent: "center" },
});
