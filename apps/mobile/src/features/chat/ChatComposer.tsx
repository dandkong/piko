import { useEffect, useLayoutEffect, useRef, useState, type ComponentRef } from "react";
import { Platform, Text, TextInput, type TextStyle, View } from "react-native";
import { ArrowUp, Paperclip, Plus, Square, X } from "lucide-react-native";
import { useTheme } from "../../theme";
import { useTranslation } from "../../i18n";
import { IconButton } from "../../components/IconButton";
import { TactilePressable } from "../../components/TactilePressable";
import { useChatStyles } from "./styles";
import type { ChatSendMode } from "../../../../../shared/chat";
import { handleComposerKeyDown } from "./composerKeyboard";
import type { PendingAttachment } from "./useChatAttachments";

// The composer surface supplies the focus indicator; hide the browser's inner textarea outline.
// React Native's types omit "none", which react-native-web supports.
const webInputStyle =
  Platform.OS === "web"
    ? ({ outlineStyle: "none" } as unknown as TextStyle)
    : undefined;
type Props = {
  recipientName: string;
  focusRequested: boolean;
  onFocusRequestHandled: () => void;
  draft: string;
  onChange: (value: string) => void;
  loading: boolean;
  busy: boolean;
  submitting: boolean;
  attachments: PendingAttachment[];
  attaching: boolean;
  onAttach: () => void;
  onPasteFiles: (files: File[]) => void;
  onRemoveAttachment: (id: string) => void;
  onSend: (text?: string, mode?: ChatSendMode) => void;
  onStop: () => void;
};

export function ChatComposer({
  recipientName,
  focusRequested,
  onFocusRequestHandled,
  draft,
  onChange,
  loading,
  busy,
  submitting,
  attachments,
  attaching,
  onAttach,
  onPasteFiles,
  onRemoveAttachment,
  onSend,
  onStop,
}: Props) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const styles = useChatStyles();
  const [inputHeight, setInputHeight] = useState(44);
  const [inputWidth, setInputWidth] = useState(0);
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const canSend =
    !loading && !submitting && !attaching && (!!draft.trim() || attachments.length > 0);
  const showStop = busy && !draft.trim() && !attachments.length;
  useEffect(() => {
    if (Platform.OS !== "web" || !inputRef.current) return;
    const input = inputRef.current as unknown as HTMLTextAreaElement;
    const onKeyDown = (event: KeyboardEvent) =>
      handleComposerKeyDown(event, canSend, mode => onSend(undefined, mode));
    input.addEventListener("keydown", onKeyDown);
    return () => input.removeEventListener("keydown", onKeyDown);
  }, [canSend, onSend]);
  useEffect(() => {
    if (Platform.OS !== "web" || !inputRef.current) return;
    const input = inputRef.current as unknown as HTMLTextAreaElement;
    const onPaste = (event: ClipboardEvent) => {
      const data = event.clipboardData;
      if (!data) return;
      const files = Array.from(data.files);
      if (!files.length) {
        for (const item of Array.from(data.items)) {
          if (item.kind === "file") {
            const file = item.getAsFile();
            if (file) files.push(file);
          }
        }
      }
      if (files.length) onPasteFiles(files);
      // Keep the browser's normal text paste, including when clipboard also contains files.
    };
    input.addEventListener("paste", onPaste);
    return () => input.removeEventListener("paste", onPaste);
  }, [onPasteFiles]);
  useLayoutEffect(() => {
    if (Platform.OS !== "web" || !inputRef.current) return;
    const input = inputRef.current as unknown as HTMLTextAreaElement;
    // scrollHeight includes the current box height. Collapse it before measuring
    // so deleting text can shrink the composer as well as typing can grow it.
    const scrollTop = input.scrollTop;
    input.style.height = "0px";
    const height = Math.max(44, Math.min(140, input.scrollHeight));
    input.style.height = `${height}px`;
    input.scrollTop = scrollTop;
    setInputHeight(height);
  }, [draft, inputWidth]);
  // Move the caret and reveal it after the Web textarea has resized for the draft.
  useLayoutEffect(() => {
    if (!focusRequested) return;
    const input = inputRef.current;
    input?.focus();
    if (Platform.OS === "web" && input) {
      // A remounted composer restores the draft, but the browser starts its caret at zero.
      const textarea = input as unknown as HTMLTextAreaElement;
      const end = textarea.value.length;
      textarea.setSelectionRange(end, end);
      // React may still apply the measured height in a second render.
      requestAnimationFrame(() => {
        if (document.activeElement === textarea && textarea.selectionStart === textarea.value.length && textarea.selectionEnd === textarea.value.length) {
          textarea.scrollTop = textarea.scrollHeight;
        }
      });
    }
    onFocusRequestHandled();
  }, [focusRequested, onFocusRequestHandled]);
  useEffect(() => {
    if (Platform.OS !== "web" && !draft) setInputHeight(44);
  }, [draft]);
  const sendDisabled = !showStop && !canSend;
  return (
    <View style={styles.composer}>
      {attachments.length > 0 && (
        <View style={styles.composerAttachments}>
          {attachments.map((item) => (
            <View key={item.id} style={styles.composerAttachment}>
              <Paperclip size={13} strokeWidth={1.8} color={colors.muted} />
              <Text numberOfLines={1} style={styles.composerAttachmentName}>
                {item.name || item.id}
              </Text>
              <TactilePressable
                accessibilityLabel={t("chat.removeAttachment", { name: item.name || item.id })}
                accessibilityRole="button"
                hitSlop={10}
                onPress={() => onRemoveAttachment(item.id)}
                scaleTo={0.9}
                style={styles.attachmentRemoveHit}
                faceStyle={styles.attachmentRemove}
                variant="plain"
              >
                <X size={13} strokeWidth={2} color={colors.muted} />
              </TactilePressable>
            </View>
          ))}
        </View>
      )}
      <View style={styles.composerRow}>
        <IconButton
          disabled={loading || attaching}
          label={t("chat.addAttachment")}
          onPress={onAttach}
          variant="plain"
        >
          <Plus size={22} strokeWidth={1.8} color={colors.text} />
        </IconButton>
        <TextInput
          ref={inputRef}
          value={draft}
          onChangeText={onChange}
          onLayout={
            Platform.OS === "web"
              ? (event) => setInputWidth(event.nativeEvent.layout.width)
              : undefined
          }
          onContentSizeChange={
            Platform.OS === "web"
              ? undefined
              : (event) => {
                  setInputHeight(
                    Math.max(
                      44,
                      Math.min(140, event.nativeEvent.contentSize.height),
                    ),
                  );
                }
          }
          placeholder={t(loading ? "chat.connecting" : "chat.placeholder")}
          placeholderTextColor={colors.muted}
          style={[styles.input, webInputStyle, { height: inputHeight }]}
          multiline
          submitBehavior={Platform.OS === "web" ? "newline" : "submit"}
          returnKeyType="send"
          onSubmitEditing={
            Platform.OS === "web"
              ? undefined
              : (event) => {
                  if (!loading && !submitting && event.nativeEvent.text.trim()) {
                    onSend(event.nativeEvent.text);
                  }
                }
          }
          accessibilityLabel={t("chat.inputLabel", { name: recipientName })}
        />
        <IconButton
          disabled={sendDisabled}
          label={t(showStop ? "chat.stop" : "chat.send")}
          onPress={showStop ? onStop : () => onSend()}
          variant={showStop ? "soft" : "primary"}
        >
          {showStop ? (
            <Square
              size={18}
              color={colors.text}
              fill={colors.text}
              strokeWidth={0}
            />
          ) : (
            <ArrowUp size={22} strokeWidth={1.8} color={colors.primaryForeground} />
          )}
        </IconButton>
      </View>
    </View>
  );
}
