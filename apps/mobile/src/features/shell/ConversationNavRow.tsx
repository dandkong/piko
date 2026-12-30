import type { AssistantAvatarId } from "../../../../../shared/assistants";
import { AssistantAvatar } from "./AssistantAvatar";
import { useEffect, type ComponentRef, type Ref } from "react";
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import { MoreVertical } from "lucide-react-native";
import { StyleSheet, Text, View, type GestureResponderEvent } from "react-native";
import { rowMenuStatus, rowMenuTrigger, TactileListRow } from "../../components/TactileListRow";
import { TactilePressable } from "../../components/TactilePressable";
import { useTranslation } from "../../i18n";
import { controlSizes, radii, useTheme, useThemeStyles, type ThemeColors } from "../../theme";

export function ConversationNavRow({ title, avatarId, label, selected, disabled, onPress, testID, busy, unread, statusTestID, menuRef, menuLabel, menuHint, menuOpen, menuTestID, onMenu }: {
  title: string; avatarId?: AssistantAvatarId; label: string; selected: boolean; disabled?: boolean;
  onPress: (event?: GestureResponderEvent) => void; testID: string; busy?: boolean; unread?: boolean; statusTestID: string; menuRef?: Ref<ComponentRef<typeof View>>;
  menuLabel: string; menuHint?: string; menuOpen?: boolean; menuTestID?: string; onMenu: () => void;
}) {
  const styles = useThemeStyles(createStyles);
  const { colors } = useTheme();
  const { t } = useTranslation();
  const status = disabled ? undefined : busy ? "running" : unread ? "unread" : undefined;
  return <TactileListRow surfaceVariant="compact" selected={selected} style={[styles.row, avatarId && styles.assistantRow]}>
    <TactilePressable accessibilityRole="button" accessibilityLabel={status ? `${label} · ${t(`conversation.${status}`)}` : label} accessibilityState={{ selected }}
      disabled={disabled} onPress={onPress} variant="plain" selected={selected} stateFill={false} scaleTo={1}
      style={styles.titleHit} faceStyle={[styles.titleRow, avatarId && styles.assistantTitleRow]} testID={testID}>
      {avatarId && <AssistantAvatar avatarId={avatarId} size={32} />}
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

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  row: { minHeight: 44, flexDirection: "row", alignItems: "stretch", gap: 0 },
  titleHit: { flex: 1, minWidth: 0, alignSelf: "stretch" },
  titleRow: { flex: 1, alignSelf: "stretch", minHeight: 44, paddingLeft: 10, paddingRight: 2, flexDirection: "row", gap: 4, alignItems: "center", borderRadius: radii.control },
  assistantRow: { minHeight: 48 },
  assistantTitleRow: { minHeight: 48, gap: 8 },
  titleText: { flex: 1, minWidth: 0, color: colors.text, fontSize: 15 },
  trailing: { flexDirection: "row", alignItems: "stretch" },
  statusSlot: { width: 14, flexShrink: 0, alignItems: "center", justifyContent: "center" },
  menuSlot: { width: controlSizes.sm, alignItems: "center", justifyContent: "center" },
  menuHit: { flex: 1, alignSelf: "stretch", alignItems: "center", justifyContent: "center" },
  menuFace: { width: controlSizes.sm, height: controlSizes.sm, alignSelf: "center", borderRadius: controlSizes.sm / 2, alignItems: "center", justifyContent: "center" },
});
