import { useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Text,
  View,
  type ListRenderItemInfo,
} from "react-native";
import { ArrowDown } from "lucide-react-native";
import Animated from "react-native-reanimated";
import { CHAT_PAGE_SIZE, type Message, type MessageAttachment } from "../../../../../shared/chat";
import { useRowMenuMode } from "../../adaptation";
import { formatMessageQuote } from "../../../../../shared/message-quote";
import { ChatSelectionQuote } from "./ChatSelectionQuote";
import { MessageBubble } from "./MessageBubble";
import { useTheme } from "../../theme";
import { useTranslation } from "../../i18n";
import { IconButton } from "../../components/IconButton";
import { TactilePressable } from "../../components/TactilePressable";
import { MarkdownContent } from "../../components/MarkdownContent";
import { ErrorNotice } from "../../components/ErrorNotice";
import { AttachmentList } from "./AttachmentList";
import { useChatStore } from "./ChatProvider";
import { useChatStyles } from "./styles";
import { formatTimestamp, messageDividerTimestamp } from "./time-divider";
import { useChatScroll } from "./useChatScroll";
import { ReplyWaitingDots } from "./ReplyWaitingDots";
import { useReplyWaitingEntrance } from "./useReplyWaitingEntrance";

export const MESSAGE_GAP = 13;
const MessageSeparator = () => <View style={{ height: MESSAGE_GAP }} />;

/** Only the visible conversation mounts a list; each visit starts at the latest message. */
export function ChatTab({ headerHeight, footerHeight, onAttachmentPreview, onDownloadError, onQuoteFocus }: {
  headerHeight: number;
  footerHeight: number;
  onAttachmentPreview: (item: MessageAttachment) => void;
  onDownloadError: () => void;
  onQuoteFocus: () => void;
}) {
  const { colors } = useTheme();
  const { t, language } = useTranslation();
  const styles = useChatStyles();
  const showActions = useRowMenuMode() === "on-interaction";
  const { messages, messageKey, setDraft, loading, submitting, latestLocalSendId, awaitingReply, error, errorTone, retryLabel, retryBusy, retry, dismissError, hasOlder, loadingOlder, olderError, loadOlder } = useChatStore();
  const waitingStyle = useReplyWaitingEntrance(latestLocalSendId);
  // On Web, the first bottom measurement must include the entire already-loaded
  // history. Freezing this count avoids growing the initial window on prepend.
  const [initialRenderCount] = useState(() =>
    Platform.OS === "web" ? Math.max(CHAT_PAGE_SIZE, messages.length) : CHAT_PAGE_SIZE,
  );
  const lastMessage = messages[messages.length - 1];
  const hasEmptyAssistant = lastMessage?.role === "assistant" && !lastMessage.content.trim() && !lastMessage.attachments?.length;
  const waitingAfter = hasEmptyAssistant ? messages[messages.length - 2] : lastMessage;
  const showWaiting = awaitingReply && waitingAfter?.role === "user";
  const waitingBubble = showWaiting ? (
    <Animated.View accessible accessibilityLabel={t("chat.awaitingReply")} testID="chat-reply-waiting"
      style={[styles.bubble, styles.assistantBubble, latestLocalSendId && waitingAfter.requestId === latestLocalSendId ? waitingStyle : undefined]}>
      <ReplyWaitingDots />
    </Animated.View>
  ) : null;
  const scroll = useChatScroll({
    loading,
    submitting,
    latestLocalSendId,
    onNearStart: () => {
      if (hasOlder && !loadingOlder && !olderError) fetchOlder();
    },
  });
  const fetchOlder = () => void loadOlder(scroll.beforePrepend);
  const quoteMessage = (text: string) => {
    const quote = formatMessageQuote(text);
    if (!quote) return;
    setDraft(draft => `${quote}\n\n${draft}`);
    onQuoteFocus();
  };
  const renderMessage = ({ item, index }: ListRenderItemInfo<Message>) => {
    const hasContent = !!item.content.trim();
    if (!hasContent && !item.attachments?.length) return item === lastMessage && hasEmptyAssistant ? waitingBubble : null;
    const timestamp = messageDividerTimestamp(messages, index);
    const divider = timestamp !== undefined
      ? <Text accessibilityLabel={t("chat.messageTime")} style={styles.timeDivider}>{formatTimestamp(timestamp, Date.now(), language)}</Text> : null;
    const canQuote = showActions && hasContent && !item.id.startsWith("live-");
    const body = (
      <View style={{ gap: 7 }}>
        {(item.sender || item.delegatedBy === "piko") && <Text style={{ color: colors.muted, fontSize: 12 }}>
          {item.sender ? t("assistant.sentBy", { name: item.sender.name }) : t("assistant.delegated")}
        </Text>}
        <AttachmentList attachments={item.attachments} onPreview={onAttachmentPreview} onDownloadError={onDownloadError} />
        {hasContent && <MarkdownContent content={item.content} quoteSelectable={canQuote} streaming={item.role === "assistant" && item.id.startsWith("live-")} />}
      </View>
    );
    return <>
      {divider}
      <MessageBubble id={item.id} own={item.role === "user"} queuedMode={item.queuedMode} onQuote={canQuote ? () => quoteMessage(item.content) : undefined}>{body}</MessageBubble>
    </>;
  };

  return (
    <View style={styles.main}>
      <ChatSelectionQuote enabled={showActions} onQuote={quoteMessage} testID="chat-conversation-viewport" style={styles.conversationViewport}>
        <FlatList
          testID="chat-list"
          ref={scroll.listRef}
          initialNumToRender={initialRenderCount}
          maxToRenderPerBatch={CHAT_PAGE_SIZE}
          windowSize={CHAT_PAGE_SIZE * 2 + 1}
          updateCellsBatchingPeriod={0}
          style={styles.conversation}
          data={messages}
          extraData={`${language}:${showWaiting}:${showActions}`}
          keyExtractor={messageKey}
          renderItem={renderMessage}
          ItemSeparatorComponent={MessageSeparator}
          // Reserve one message gap at each measured content boundary; fade extents are visual only.
          contentContainerStyle={[styles.messageList, {
            paddingTop: headerHeight + MESSAGE_GAP,
            paddingBottom: footerHeight + MESSAGE_GAP,
          }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          scrollEventThrottle={16}
          {...scroll.listProps}
          ListHeaderComponent={hasOlder ? (
            <View style={{ height: 40, alignItems: "center", justifyContent: "center" }}>
              {loadingOlder ? <ActivityIndicator accessibilityLabel={t("chat.loadingOlder")} color={colors.muted} size="small" /> : (
                <TactilePressable accessibilityRole="button" accessibilityLabel={t(olderError ? "chat.retryOlder" : "chat.loadOlder")}
                  onPress={fetchOlder} variant="plain" scaleTo={1} faceStyle={styles.loadOlderButton}>
                  <Text style={styles.muted}>{t(olderError ? "chat.olderFailed" : "chat.loadOlder")}</Text>
                </TactilePressable>
              )}
            </View>
          ) : undefined}
          ListEmptyComponent={loading ? (
            <View style={styles.centerState}>
              <ActivityIndicator color={colors.muted} />
              <Text style={styles.muted}>{t("chat.opening")}</Text>
            </View>
          ) : undefined}
          ListFooterComponent={(
            <View>
              {showWaiting && !hasEmptyAssistant && <View style={{ marginTop: MESSAGE_GAP }}>{waitingBubble}</View>}
              {!!error && (
                <View style={{ marginVertical: 10 }}><ErrorNotice message={error} tone={errorTone}
                  actionLabel={retryLabel} onAction={retryLabel ? () => void retry() : undefined} busy={retryBusy} onDismiss={dismissError}
                  testID="chat-error-notice" /></View>
              )}
            </View>
          )}
        />
        {scroll.awayFromLatest && (
          <View pointerEvents="box-none" style={[styles.latestButtonOverlay, { bottom: footerHeight + 12 }]}>
            <IconButton
              label={t("chat.latest")}
              onPress={() => scroll.scrollToLatest(true)}
              style={styles.latestButtonShadow}
            >
              <ArrowDown size={22} strokeWidth={1.8} color={colors.text} />
            </IconButton>
          </View>
        )}
      </ChatSelectionQuote>
    </View>
  );
}
