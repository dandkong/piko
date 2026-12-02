import { Children, Fragment, type ComponentRef, type ReactNode, useRef, useState } from "react";
import { StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { ChevronDown } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { radii, useTheme, useThemeStyles, type ThemeColors, type ThemeStateColors } from "../../theme";
import { TactilePressable } from "../../components/TactilePressable";

/** Grouped settings card: optional title, one surface, hairline dividers between rows. */
export function SettingsSection({ title, children, testID }: { title?: string; children: ReactNode; testID?: string }) {
  const styles = useThemeStyles(createStyles);
  const rows = Children.toArray(children).filter(Boolean);
  return (
    <View style={styles.section} testID={testID}>
      {title ? <Text style={styles.title}>{title}</Text> : null}
      <View style={styles.card}>
        {rows.map((row, index) => (
          <Fragment key={index}>
            {index > 0 && <View style={styles.divider} />}
            {row}
          </Fragment>
        ))}
      </View>
    </View>
  );
}

/** A row is a label only; the control on the right owns the hit area and focus. */
export function SettingsRow({ label, children, testID }: { label: string; children?: ReactNode; testID?: string }) {
  const styles = useThemeStyles(createStyles);
  return (
    <View style={styles.row} testID={testID}>
      <Text style={styles.label}>{label}</Text>
      {children}
    </View>
  );
}

/** Boxed single-choice control; only this box is pressable, as in a native settings row. */
export function SettingsSelect({ value, accessibilityLabel, expanded, disabled = false, onPress, testID }: {
  value: string;
  accessibilityLabel?: string;
  expanded?: boolean;
  disabled?: boolean;
  onPress: (anchor: ComponentRef<typeof View> | null) => void;
  testID?: string;
}) {
  const { colors } = useTheme();
  const styles = useThemeStyles(createStyles);
  const controlAnchor = useRef<ComponentRef<typeof View>>(null);
  return (
    <View ref={controlAnchor} collapsable={false} style={styles.selectSlot}>
      <TactilePressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? value}
        accessibilityState={{ expanded: !!expanded }}
        disabled={disabled}
        onPress={() => onPress(controlAnchor.current)}
        scaleTo={1}
        style={styles.selectHit}
        faceStyle={styles.select}
        testID={testID}
        variant="soft"
      >
        <Text numberOfLines={1} style={styles.selectValue}>{value}</Text>
        <ChevronDown size={16} strokeWidth={1.8} color={colors.muted} />
      </TactilePressable>
    </View>
  );
}

/** Opens a menu under the control, right-aligned to it, sized to its options. */
export function useAnchoredMenu(count: number, itemHeight = 36) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [menu, setMenu] = useState<{ right: number; top: number; height: number; maxWidth: number }>();
  const open = (anchor: ComponentRef<typeof View> | null) => {
    anchor?.measureInWindow((x, y, anchorWidth, anchorHeight) => {
      const margin = 16;
      const gap = 6;
      const right = Math.max(margin, width - x - anchorWidth);
      const desiredHeight = count * itemHeight + 12;
      const below = y + anchorHeight + gap;
      const belowSpace = Math.max(0, height - insets.bottom - margin - below);
      const aboveSpace = Math.max(0, y - insets.top - margin - gap);
      const useBelow = belowSpace >= desiredHeight || belowSpace >= aboveSpace;
      const menuHeight = Math.min(desiredHeight, useBelow ? belowSpace : aboveSpace);
      const top = useBelow ? below : y - menuHeight - gap;
      setMenu({ right, top, height: menuHeight, maxWidth: width - margin * 2 });
    });
  };
  return { menu, open, close: () => setMenu(undefined) };
}

function createStyles(colors: ThemeColors, _stateColors: ThemeStateColors) {
  return StyleSheet.create({
    section: { marginHorizontal: 20, gap: 10, paddingTop: 14 },
    title: { color: colors.text, fontSize: 16, lineHeight: 22, fontWeight: "600" },
    card: {
      borderWidth: 1,
      borderColor: colors.line,
      borderRadius: radii.card,
      backgroundColor: colors.card,
      overflow: "hidden",
    },
    divider: { height: 1, marginLeft: 16, backgroundColor: colors.line },
    row: {
      minHeight: 56,
      width: "100%",
      flexDirection: "row",
      alignItems: "center",
      gap: 16,
      paddingHorizontal: 16,
      paddingVertical: 10,
    },
    label: { flexGrow: 1, flexShrink: 1, color: colors.text, fontSize: 15, lineHeight: 21, fontWeight: "600" },
    selectSlot: { flexShrink: 0, maxWidth: 280 },
    selectHit: { maxWidth: 280 },
    select: {
      minHeight: 36,
      maxWidth: 280,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingLeft: 12,
      paddingRight: 10,
      borderWidth: 1,
      borderColor: colors.line,
      borderRadius: radii.control,
    },
    selectValue: { flexShrink: 1, color: colors.text, fontSize: 14, lineHeight: 20 },
  });
}
