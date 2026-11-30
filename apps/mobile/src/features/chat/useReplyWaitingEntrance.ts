import { useLayoutEffect, useRef } from "react";
import {
  cancelAnimation, Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withDelay, withTiming,
} from "react-native-reanimated";
import { motion } from "../../theme";

export function useReplyWaitingEntrance(requestId?: string) {
  const handled = useRef(requestId);
  const waitingOpacity = useSharedValue(1);
  useLayoutEffect(() => {
    // A newly mounted tab starts settled. Only a send in this visit plays.
    if (requestId === handled.current) return;
    handled.current = requestId;
    cancelAnimation(waitingOpacity);
    if (!requestId) {
      waitingOpacity.value = 1;
      return;
    }
    waitingOpacity.value = 0;
    const easing = Easing.out(Easing.cubic);
    waitingOpacity.value = withDelay(motion.replyWaitingDelay,
      withTiming(1, { duration: motion.replyWaitingIn, easing, reduceMotion: ReduceMotion.Never }),
      ReduceMotion.Never);
  }, [requestId, waitingOpacity]);
  return useAnimatedStyle(() => ({ opacity: waitingOpacity.value }));
}
