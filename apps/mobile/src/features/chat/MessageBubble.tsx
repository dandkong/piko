import type { ReactNode } from "react";
import { View } from "react-native";
import { useChatStyles } from "./styles";

export type MessageBubbleProps = {
  children: ReactNode;
  id: string;
  own: boolean;
  onQuote?: () => void;
};

export function MessageBubble({ children, id, own }: MessageBubbleProps) {
  const styles = useChatStyles();
  return <View testID={`chat-message-${id}`} style={[styles.bubble, own ? styles.userBubble : styles.assistantBubble]}>{children}</View>;
}
