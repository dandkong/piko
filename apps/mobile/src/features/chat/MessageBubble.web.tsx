import { useState } from "react";
import { View, type ViewStyle } from "react-native";
import { Reply } from "lucide-react-native";
import { IconButton } from "../../components/IconButton";
import { useTranslation } from "../../i18n";
import { controlSizes, useTheme } from "../../theme";
import { messageBubbleWidth, useChatStyles } from "./styles";
import type { MessageBubbleProps } from "./MessageBubble";

const replyGap = 4;
const replyFootprint = controlSizes.sm + replyGap;

// Preserve the usual bubble limit unless the row is too narrow to fit the overlay.
const maxWidthWithReply = (own: boolean) =>
  `min(${own ? messageBubbleWidth.user : messageBubbleWidth.assistant}, calc(100% - ${replyFootprint}px))` as ViewStyle["maxWidth"];

export function MessageBubble({ children, id, own, queuedMode, onQuote }: MessageBubbleProps) {
  const styles = useChatStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const showReply = hovered || focused;

  const bubble = <View
    testID={`chat-message-${id}`}
    style={[styles.bubble, own ? styles.userBubble : styles.assistantBubble, own && queuedMode && styles.queuedUserBubble, own && queuedMode === "followUp" && styles.followUpBubble, onQuote && { maxWidth: maxWidthWithReply(own) }]}
  >
    {children}
    {onQuote && <div data-testid="chat-message-actions"
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={{
        position: "absolute", top: "50%", transform: "translateY(-50%)",
        ...(own ? { right: "100%", paddingRight: replyGap } : { left: "100%", paddingLeft: replyGap }),
        opacity: showReply ? 1 : 0, pointerEvents: showReply ? "auto" : "none",
      }}>
      <IconButton size="sm" variant="plain" label={t("chat.replyToMessage")} onPress={onQuote}>
        <Reply size={16} color={colors.muted} />
      </IconButton>
    </div>}
  </View>;

  if (!onQuote) return bubble;
  // The row owns hover; the bubble still owns sizing, alignment, and the overlay anchor.
  return <div
    onPointerEnter={event => { if (event.pointerType === "mouse") setHovered(true); }}
    onPointerLeave={() => setHovered(false)}
    style={{ display: "flex", flexDirection: "column", width: "100%" }}
  >{bubble}</div>;
}
