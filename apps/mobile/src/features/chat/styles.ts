import { StyleSheet } from "react-native";
import { radii, useThemeStyles, type ThemeColors, type ThemeStateColors } from "../../theme";

export const messageBubbleWidth = { user: "85%", assistant: "95%" } as const;

function createStyles(colors: ThemeColors, stateColors: ThemeStateColors) {
  return StyleSheet.create({
  main: {
    flex: 1,
    minHeight: 0,
  },
  conversation: {
    flex: 1,
  },
  conversationViewport: {
    flex: 1,
    minHeight: 0,
    position: "relative",
  },
  messageList: {
    flexGrow: 1,
  },
  centerState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 18,
    paddingVertical: 34,
  },
  loadOlderButton: {
    minHeight: 36,
    justifyContent: "center",
    paddingHorizontal: 12,
    borderRadius: radii.control,
  },
  muted: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 21,
  },
  timeDivider: {
    alignSelf: "center",
    color: colors.weak,
    fontSize: 12,
    lineHeight: 18,
    marginTop: 4,
    marginBottom: 8,
  },
  bubble: {
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderRadius: radii.card,
  },
  userBubble: {
    alignSelf: "flex-end",
    maxWidth: messageBubbleWidth.user,
    backgroundColor: colors.blue,
    borderBottomRightRadius: radii.control,
  },
  queuedUserBubble: {
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: colors.blue,
    borderStyle: "solid",
    paddingHorizontal: 15,
    paddingVertical: 12,
  },
  followUpBubble: {
    borderStyle: "dashed",
  },
  assistantBubble: {
    alignSelf: "flex-start",
    maxWidth: messageBubbleWidth.assistant,
    backgroundColor: colors.agentCard,
    borderBottomLeftRadius: radii.control,
  },
  replyWaitingDots: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    width: 36,
    height: 24,
  },
  replyWaitingDot: {
    width: 8,
    height: 8,
    borderRadius: radii.pill,
    backgroundColor: colors.muted,
  },
  latestButtonOverlay: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 12,
    zIndex: 1,
    alignItems: "center",
  },
  latestButtonShadow: {
    borderRadius: radii.pill,
    shadowColor: colors.text,
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  composer: {
    backgroundColor: colors.panel,
    borderRadius: radii.panel,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: 8,
    paddingVertical: 5,
    shadowColor: colors.text,
    shadowOpacity: 0.06,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  composerAttachment: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    maxWidth: 220,
    backgroundColor: stateColors.soft,
    borderRadius: radii.control,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  composerRow: {
    flexDirection: "row",
    gap: 7,
    alignItems: "flex-end",
  },
  composerAttachments: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    paddingHorizontal: 6,
    paddingTop: 4,
    paddingBottom: 6,
  },
  composerAttachmentName: {
    flexShrink: 1,
    color: colors.text,
    fontSize: 12,
  },
  attachmentRemoveHit: {
    width: 24,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  attachmentRemove: {
    width: 24,
    height: 24,
    borderRadius: radii.pill,
  },
  attachmentRow: {
    maxWidth: "100%",
    gap: 4,
  },
  attachmentActions: {
    flexDirection: "row",
    alignItems: "center",
  },
  attachmentHit: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 0,
  },
  attachmentChip: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-start",
    gap: 10,
    minHeight: 48,
    borderRadius: radii.control,
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  attachmentIcon: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.control,
    backgroundColor: stateColors.soft,
  },
  attachmentName: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 0,
    color: colors.text,
    fontSize: 14,
    lineHeight: 20,
  },
  audioError: {
    color: colors.danger,
    fontSize: 12,
    paddingHorizontal: 8,
  },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 140,
    color: colors.text,
    fontSize: 16,
    lineHeight: 24,
    paddingHorizontal: 2,
    paddingTop: 10,
    paddingBottom: 10,
  },
  });
}

export function useChatStyles() {
  return useThemeStyles(createStyles);
}
