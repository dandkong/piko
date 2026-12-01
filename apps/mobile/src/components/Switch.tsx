import { useEffect } from "react";
import { StyleSheet } from "react-native";
import Animated, { Easing, interpolateColor, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { motion, useTheme, useThemeStyles, type ThemeColors, type ThemeStateColors } from "../theme";
import { TactilePressable } from "./TactilePressable";

const geometry = { width: 44, height: 26, inset: 3, thumb: 20 } as const;
const travel = geometry.width - geometry.thumb - geometry.inset * 2;

/** Visual only; the owning row or button supplies the hit area, focus ring and switch role. */
export function SwitchFace({ value }: { value: boolean }) {
  const { colors } = useTheme();
  const styles = useThemeStyles(createStyles);
  const progress = useSharedValue(value ? 1 : 0);
  useEffect(() => {
    progress.value = withTiming(value ? 1 : 0, { duration: motion.toggle, easing: Easing.out(Easing.cubic) });
  }, [progress, value]);
  const trackStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(progress.value, [0, 1], [colors.line, colors.lineStrong]),
  }));
  const thumbStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(progress.value, [0, 1], [colors.weak, colors.text]),
    transform: [{ translateX: progress.value * travel }],
  }));
  return (
    <Animated.View style={[styles.track, trackStyle]}>
      <Animated.View style={[styles.thumb, thumbStyle]} />
    </Animated.View>
  );
}

/** Standalone toggle; only the switch itself is pressable inside a settings row. */
export function Switch({ value, onValueChange, label, disabled = false, testID }: {
  value: boolean;
  onValueChange: (value: boolean) => void;
  label: string;
  disabled?: boolean;
  testID?: string;
}) {
  const styles = useThemeStyles(createStyles);
  return (
    <TactilePressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value }}
      disabled={disabled}
      hitSlop={{ top: 9, bottom: 9 }}
      onPress={() => onValueChange(!value)}
      scaleTo={1}
      stateFill={false}
      style={styles.hit}
      testID={testID}
    >
      <SwitchFace value={value} />
    </TactilePressable>
  );
}

function createStyles(_colors: ThemeColors, _stateColors: ThemeStateColors) {
  return StyleSheet.create({
    hit: { width: geometry.width, height: geometry.height },
    track: {
      width: geometry.width,
      height: geometry.height,
      borderRadius: geometry.height / 2,
      padding: geometry.inset,
      justifyContent: "center",
    },
    thumb: { width: geometry.thumb, height: geometry.thumb, borderRadius: geometry.thumb / 2 },
  });
}
