import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { FormInput } from "./FormInput";
import { useDismissOnBack } from "../hooks/useDismissOnBack";
import { radii, useThemeStyles, type ThemeColors, type ThemeStateColors } from "../theme";
import { PrimaryTextButton, TextButton } from "./TextButton";
import { useTranslation } from "../i18n";

export type TextInputDialogProps = {
  title: string;
  inputLabel?: string;
  value: string;
  onChangeText: (value: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
  busy?: boolean;
  disabled?: boolean;
  error?: string;
  maxLength?: number;
  placeholder?: string;
  confirmLabel?: string;
  testID?: string;
};

/** Controlled single-line input. The caller initializes the value and closes it only after a successful save. */
export function TextInputDialog({ visible, ...props }: TextInputDialogProps & { visible: boolean }) {
  return <Modal transparent visible={visible} animationType="fade" onRequestClose={() => { if (!props.busy) props.onCancel(); }}>
    {visible && <TextInputDialogContent {...props} />}
  </Modal>;
}

/** Reuse inside an existing Modal when a menu transitions into an input without stacking native modals. */
export function TextInputDialogContent({ title, inputLabel = title, value, onChangeText, onConfirm, onCancel,
  busy = false, disabled = false, error, maxLength, placeholder, confirmLabel, testID }: TextInputDialogProps) {
  const { t } = useTranslation();
  const styles = useThemeStyles(createStyles);
  const canConfirm = !busy && !disabled && !!value.trim();
  useDismissOnBack(true, () => { if (!busy) onCancel(); }, { capture: true });
  return <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : Platform.OS === "android" ? "height" : undefined}>
    <Pressable accessibilityRole="button" accessibilityLabel={t("common.closeDialog", { title })} disabled={busy}
      style={[StyleSheet.absoluteFill, styles.scrim]} onPress={onCancel} />
    <View role="dialog" accessibilityLabel={title} accessibilityViewIsModal testID={testID} style={styles.dialog}>
      <Text style={styles.title}>{title}</Text>
      <FormInput accessibilityLabel={inputLabel} autoFocus value={value} onChangeText={onChangeText}
        maxLength={maxLength} placeholder={placeholder} editable={!busy && !disabled}
        returnKeyType="done" onSubmitEditing={() => { if (canConfirm) onConfirm(); }} />
      {error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}
      <View style={styles.actions}>
        <TextButton label={t("common.cancelDialog", { title })} disabled={busy} onPress={onCancel}><Text style={styles.muted}>{t("common.cancel")}</Text></TextButton>
        <PrimaryTextButton label={t("common.confirmDialog", { title })} disabled={!canConfirm} onPress={onConfirm}
          text={busy ? t("common.saving") : confirmLabel ?? t("common.confirm")} />
      </View>
    </View>
  </KeyboardAvoidingView>;
}
function createStyles(colors: ThemeColors, _stateColors: ThemeStateColors) {
  return StyleSheet.create({
  root: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24 },
  scrim: { backgroundColor: colors.scrim },
  dialog: { width: "100%", maxWidth: 360, padding: 22, gap: 18, borderRadius: radii.card, backgroundColor: colors.panel, borderWidth: 1, borderColor: colors.line },
  title: { color: colors.text, fontSize: 18, fontWeight: "600" },
  muted: { color: colors.muted, fontSize: 13 }, error: { color: colors.danger, fontSize: 13 },
  actions: { flexDirection: "row", justifyContent: "flex-end", gap: 8 },
  });
}
