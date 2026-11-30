import { useEffect } from "react";
import { View } from "react-native";
import Animated, {
  cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming,
} from "react-native-reanimated";
import { useChatStyles } from "./styles";

export function ReplyWaitingDots() {
  const styles = useChatStyles();
  const reduceMotion = useReducedMotion();
  const phase = useSharedValue(0);
  useEffect(() => {
    if (reduceMotion) return;
    phase.value = withRepeat(withTiming(1, { duration: 1100, easing: Easing.linear }), -1);
    return () => cancelAnimation(phase);
  }, [phase, reduceMotion]);
  return (
    <View style={styles.replyWaitingDots}>
      {[0, 1, 2].map(index => <Dot key={index} phase={phase} index={index} reduceMotion={reduceMotion} />)}
    </View>
  );
}

function Dot({ phase, index, reduceMotion }: {
  phase: ReturnType<typeof useSharedValue<number>>;
  index: number;
  reduceMotion: boolean;
}) {
  const styles = useChatStyles();
  const animated = useAnimatedStyle(() => {
    if (reduceMotion) return { opacity: 0.75, transform: [{ translateY: 0 }] };
    const position = (phase.value + 1 - index * 0.14) % 1;
    const lift = position < 0.42 ? Math.sin(Math.PI * position / 0.42) : 0;
    return { opacity: 0.55 + lift * 0.45, transform: [{ translateY: -3 * lift }] };
  });
  return <Animated.View style={[styles.replyWaitingDot, animated]} />;
}
