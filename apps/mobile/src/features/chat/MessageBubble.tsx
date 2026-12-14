import type { ReactNode } from "react";
import { View } from "react-native";
import type { ChatSendMode } from "../../../../../shared/chat";
import { useChatStyles } from "./styles";

export type MessageBubbleProps = {
  children: ReactNode;
  id: string;
  own: boolean;
  queuedMode?: ChatSendMode;
  onQuote?: () => void;
};

export function MessageBubble({ children, id, own, queuedMode }: MessageBubbleProps) {
  const styles = useChatStyles();
  return <View testID={`chat-message-${id}`} style={[styles.bubble, own ? styles.userBubble : styles.assistantBubble, own && queuedMode && styles.queuedUserBubble, own && queuedMode === "followUp" && styles.followUpBubble]}>{children}</View>;
}
