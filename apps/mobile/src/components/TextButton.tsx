import type { ReactNode } from "react";
import { StyleSheet, Text, type AccessibilityState, type StyleProp, type ViewStyle } from "react-native";
import { radii, useTheme } from "../theme";
import { TactilePressable, type PressableVariant } from "./TactilePressable";

type Props = {
  children: ReactNode;
  label: string;
  onPress?: () => void;
  variant?: PressableVariant;
  disabled?: boolean;
  accessibilityState?: AccessibilityState;
  hint?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
  faceStyle?: StyleProp<ViewStyle>;
};

/** Compact text action used by retry, back, and other inline controls. */
export function TextButton({
  children,
  label,
  onPress,
  variant = "soft",
  disabled = false,
  accessibilityState,
  hint,
  testID,
  style,
  faceStyle,
}: Props) {
  return (
    <TactilePressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={accessibilityState}
      disabled={disabled}
      hitSlop={4}
      onPress={onPress}
      scaleTo={0.97}
      style={style}
      faceStyle={[styles.face, faceStyle]}
      testID={testID}
      variant={variant}
    >
      {children}
    </TactilePressable>
  );
}

/** Submit or confirm the main non-destructive action in a surface. */
export function PrimaryTextButton({ text, ...props }: Omit<Props, "children" | "variant"> & { text?: string }) {
  const { colors } = useTheme();
  return <TextButton {...props} variant="primary">
    <Text style={[styles.primaryText, { color: colors.primaryForeground }]}>{text ?? props.label}</Text>
  </TextButton>;
}

/** Destructive settings action: red label on the standard neutral button. */
export function DangerTextButton(props: Omit<Props, "children" | "variant">) {
  const { colors } = useTheme();
  return <TextButton {...props}><Text style={{ color: colors.danger }}>{props.label}</Text></TextButton>;
}

const styles = StyleSheet.create({
  primaryText: { fontSize: 14, fontWeight: "500" },
  face: {
    minHeight: 36,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radii.control,
  },
});
