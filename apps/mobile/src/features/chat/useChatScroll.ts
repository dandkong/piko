import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { FlatList, NativeScrollEvent } from "react-native";
import type { Message } from "../../../../../shared/chat";
import { motion } from "../../theme";
import { BOTTOM_EPSILON, type ChatScroll, type ChatScrollOptions } from "./chat-scroll-types";

/** Native counterpart; only a user drag, never content growth, cancels following. */
export function useChatScroll(options: ChatScrollOptions): ChatScroll {
  const listRef = useRef<FlatList<Message>>(null);
  const following = useRef(true);
  const dragging = useRef(false);
  const metrics = useRef({ contentHeight: 0, viewportHeight: 0, offset: 0 });
  const prepend = useRef<{ height: number; offset: number } | undefined>(undefined);
  const [awayFromLatest, setAwayFromLatest] = useState(false);
  const previousSend = useRef({ id: options.latestLocalSendId, submitting: options.submitting });
  const sendFrame = useRef<number | null>(null);
  const cancelSendSlide = useCallback(() => {
    if (sendFrame.current !== null) cancelAnimationFrame(sendFrame.current);
    sendFrame.current = null;
  }, []);
  const scrollToLatest = useCallback((animated: boolean) => {
    cancelSendSlide();
    following.current = true;
    prepend.current = undefined;
    setAwayFromLatest(false);
    const { contentHeight, viewportHeight } = metrics.current;
    if (!dragging.current && viewportHeight && contentHeight)
      listRef.current?.scrollToOffset({
        offset: Math.max(0, contentHeight - viewportHeight),
        animated,
      });
  }, [cancelSendSlide]);
  const slideToLatest = useCallback(() => {
    cancelSendSlide();
    following.current = true;
    prepend.current = undefined;
    setAwayFromLatest(false);
    const from = metrics.current.offset;
    const startedAt = performance.now();
    let lastOffset = from;
    const step = () => {
      const progress = Math.min(1, (performance.now() - startedAt) / motion.sendScroll);
      const { contentHeight, viewportHeight } = metrics.current;
      if (viewportHeight && contentHeight) {
        const bottom = Math.max(0, contentHeight - viewportHeight);
        const eased = progress * (2 - progress);
        const offset = Math.min(bottom, Math.max(lastOffset, from + (bottom - from) * eased));
        if (progress === 1 || Math.abs(offset - lastOffset) >= 0.5) {
          listRef.current?.scrollToOffset({ offset, animated: false });
          lastOffset = offset;
        }
      }
      sendFrame.current = progress < 1 ? requestAnimationFrame(step) : null;
    };
    sendFrame.current = requestAnimationFrame(step);
  }, [cancelSendSlide]);
  const record = (event: NativeScrollEvent) => {
    metrics.current = {
      contentHeight: event.contentSize.height,
      viewportHeight: event.layoutMeasurement.height,
      offset: event.contentOffset.y,
    };
    return event.contentSize.height - event.layoutMeasurement.height - event.contentOffset.y <= BOTTOM_EPSILON;
  };
  useLayoutEffect(() => cancelSendSlide, [cancelSendSlide]);
  useLayoutEffect(() => {
    const { latestLocalSendId: id, submitting } = options;
    const previous = previousSend.current;
    previousSend.current = { id, submitting };
    if ((id && id !== previous.id) || (submitting && !previous.submitting)) slideToLatest();
  }, [options.latestLocalSendId, options.submitting, slideToLatest]);

  return {
    listRef,
    awayFromLatest: !options.loading && awayFromLatest,
    scrollToLatest,
    beforePrepend: () => {
      if (!following.current)
        prepend.current = { height: metrics.current.contentHeight, offset: metrics.current.offset };
    },
    listProps: {
      onScrollBeginDrag: () => {
        cancelSendSlide();
        dragging.current = true;
        following.current = false;
        prepend.current = undefined;
      },
      onScrollEndDrag: ({ nativeEvent }) => {
        dragging.current = false;
        const bottom = record(nativeEvent);
        if (sendFrame.current !== null) return;
        following.current = bottom;
        setAwayFromLatest(!following.current);
      },
      onScroll: ({ nativeEvent }) => {
        if (!nativeEvent.layoutMeasurement.height) return;
        const bottom = record(nativeEvent);
        if (bottom && !dragging.current) following.current = true;
        setAwayFromLatest(!following.current && !bottom);
        if (!following.current && !options.loading && nativeEvent.contentOffset.y <= 120)
          options.onNearStart();
      },
      onLayout: ({ nativeEvent: { layout } }) => {
        if (!layout.height) return;
        metrics.current.viewportHeight = layout.height;
        if (following.current && sendFrame.current === null) scrollToLatest(false);
      },
      onContentSizeChange: (_, height) => {
        if (!height) return;
        metrics.current.contentHeight = height;
        const anchor = prepend.current;
        prepend.current = undefined;
        if (anchor && !dragging.current) {
          const offset = Math.max(0, anchor.offset + height - anchor.height);
          listRef.current?.scrollToOffset({ offset, animated: false });
        } else if (following.current && sendFrame.current === null) scrollToLatest(false);
      },
    },
  };
}
