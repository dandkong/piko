import type { ReactNode } from "react";
import { Check } from "lucide-react-native";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { radii, useTheme, useThemeStyles, type ThemeColors, type ThemeStateColors } from "../theme";
import { AppScrollView } from "./AppScrollView";
import { TactilePressable } from "./TactilePressable";

export type AnchoredMenuAction = {
  id: string;
  label: string;
  accessibilityLabel: string;
  icon?: ReactNode;
  /** Supplying a boolean for every action makes this a single-choice menu. */
  selected?: boolean;
  onPress: () => void;
  destructive?: boolean;
  disabled?: boolean;
  hint?: string;
};

/** Menu content shared by row overflow menus while the caller owns the Modal lifecycle. */
export function AnchoredMenuContent({
  left,
  right,
  top,
  width,
  maxWidth,
  height,
  closeLabel,
  label,
  onClose,
  actions,
  testID,
}: {
  left?: number;
  right?: number;
  top: number;
  width?: number;
  maxWidth?: number;
  height?: number;
  closeLabel: string;
  label?: string;
  onClose: () => void;
  actions: AnchoredMenuAction[];
  testID?: string;
}) {
  const { colors } = useTheme();
  const styles = useThemeStyles(createStyles);
  const singleChoice = actions.length > 0 && actions.every(action => action.selected !== undefined);
  const items = actions.map(action => (
    <TactilePressable
      key={action.id}
      accessibilityRole={singleChoice ? "radio" : "menuitem"}
      accessibilityState={singleChoice ? { checked: action.selected } : undefined}
      selected={action.selected}
      accessibilityLabel={action.accessibilityLabel}
      accessibilityHint={action.hint}
      disabled={action.disabled}
      variant="plain"
      scaleTo={1}
      faceStyle={[styles.item, singleChoice && styles.choiceItem]}
      testID={testID ? `${testID}-item-${action.id}` : undefined}
      onPress={action.onPress}
    >
      {singleChoice ? null : action.icon}
      <Text style={[styles.label, singleChoice && styles.choiceLabel, action.destructive && styles.destructive]}>{action.label}</Text>
      {singleChoice ? <View style={styles.checkSlot}>{action.selected && <Check size={16} strokeWidth={1.8} color={colors.text} />}</View> : null}
    </TactilePressable>
  ));
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={closeLabel}
        style={StyleSheet.absoluteFill}
        onPress={onClose}
      />
      <View accessibilityRole={singleChoice ? "radiogroup" : "menu"} accessibilityLabel={label} testID={testID} style={[
          styles.menu,
          singleChoice && styles.choiceMenu,
          left === undefined ? { right: right ?? 16, maxWidth, minWidth: 160 } : { left, width: width ?? 176 },
          { top },
          height ? { height } : null,
        ]}>
        {height
          ? <AppScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled">{items}</AppScrollView>
          : items}
      </View>
    </View>
  );
}

function createStyles(colors: ThemeColors, _stateColors: ThemeStateColors) {
  return StyleSheet.create({
  menu: {
    position: "absolute",
    padding: 6,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.card,
    backgroundColor: colors.panel,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 14,
    elevation: 8,
  },
  item: {
    minHeight: 36,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-start",
    paddingHorizontal: 12,
    gap: 10,
    borderRadius: radii.control,
  },
  choiceMenu: { minWidth: 160, padding: 6, overflow: "hidden" },
  choiceItem: { minHeight: 36, paddingHorizontal: 12, gap: 8, borderRadius: radii.control },
  checkSlot: { width: 16, height: 16, alignItems: "center", justifyContent: "center" },
  label: { color: colors.text, fontSize: 14, lineHeight: 20 },
  choiceLabel: { flex: 1, color: colors.text, fontSize: 14, lineHeight: 20 },
  destructive: { color: colors.danger, fontWeight: "500" },
  });
}
