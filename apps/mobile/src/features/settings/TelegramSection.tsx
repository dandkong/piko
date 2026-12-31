import { useEffect, useRef, useState } from "react";
import { Modal, Text, View } from "react-native";
import { apiFetch, readJson } from "../../api/client";
import { errorMessage } from "../../api/errors";
import { ConfirmationDialogContent } from "../../components/ConfirmationDialog";
import { FormInput } from "../../components/FormInput";
import { PrimaryTextButton } from "../../components/TextButton";
import { useDismissOnBack } from "../../hooks/useDismissOnBack";
import { useLanguage, useTranslation } from "../../i18n";
import { useTheme } from "../../theme";
import { SettingsSection } from "./SettingsSection";

const endpoint = "/api/settings/telegram";
type TelegramSettings = { userId: string };

/** A change here redirects every bound bot, so confirm the destination before applying it. */
export function TelegramSection({ onChanged }: { onChanged: () => void }) {
  const { language } = useLanguage();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const zh = language === "zh-CN";
  const [saved, setSaved] = useState<string>();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  const userId = draft.trim();
  const invalid = !!userId && (!/^[1-9]\d*$/.test(userId) || !Number.isSafeInteger(Number(userId)));
  const cancel = () => { if (!writing.current) setConfirm(false); };
  useDismissOnBack(confirm, cancel, { capture: true });

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    setSaved(undefined);
    void apiFetch(endpoint, { signal: controller.signal }).then(readJson<TelegramSettings>).then(value => {
      if (controller.signal.aborted) return;
      setSaved(value.userId);
      setDraft(value.userId);
    }).catch(cause => {
      if (!controller.signal.aborted) setError(errorMessage(cause, t("settings.loadFailed"), t));
    });
    return () => controller.abort();
  }, [reload, t]);

  const save = async () => {
    if (writing.current || saved === undefined || invalid || saved === userId) return;
    writing.current = true;
    setBusy(true);
    try {
      const response = await apiFetch(endpoint, {
        method: "PUT", headers: { "Content-Type": "application/json" }, timeoutMs: 30_000,
        body: JSON.stringify({ userId, previousUserId: saved }),
      });
      const result = await readJson<TelegramSettings>(response);
      setSaved(result.userId);
      setDraft(result.userId);
      setError("");
      onChanged();
    } catch (cause) {
      setError(errorMessage(cause, zh ? "保存结果未确认，请重新读取。" : "Save not confirmed. Reload to check.", t));
      setSaved(undefined);
    } finally {
      writing.current = false;
      setBusy(false);
      setConfirm(false);
    }
  };
  const label = zh ? "我的 Telegram ID" : "My Telegram ID";
  return <>
    <SettingsSection title="Telegram">
      <View style={{ padding: 16, gap: 10 }}>
        <Text style={{ color: colors.text, fontSize: 15, fontWeight: "600" }}>{label}</Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <FormInput accessibilityLabel={label} value={draft} onChangeText={setDraft} editable={saved !== undefined && !busy}
            keyboardType="number-pad" autoCorrect={false} autoCapitalize="none" maxLength={20} style={{ flex: 1, minWidth: 0 }} />
          {saved === undefined && error ? <PrimaryTextButton label={zh ? "重试" : "Retry"} onPress={() => setReload(n => n + 1)} />
            : <PrimaryTextButton label={zh ? "保存" : "Save"} disabled={saved === undefined || invalid || saved === userId || busy}
              onPress={() => setConfirm(true)} />}
        </View>
        {(error || invalid) && <Text accessibilityLiveRegion="polite" style={{ color: colors.danger }}>
          {error || (zh ? "请填写数字用户 ID。" : "Enter a numeric user ID.")}
        </Text>}
      </View>
    </SettingsSection>
    <Modal transparent visible={confirm} onRequestClose={cancel} animationType="fade">
      <ConfirmationDialogContent title={userId ? (zh ? "设置 Telegram 用户？" : "Set Telegram user?") : (zh ? "停用 Telegram？" : "Disable Telegram?")}
        message={userId ? (zh ? `所有已绑定的 Bot 将只接受 ${userId} 的消息，并向该用户发送回复。` : `All linked bots will receive messages from and send replies to ${userId} only.`)
          : (zh ? "所有 Bot 都会停止收发消息，保留绑定。" : "All bots will stop sending and receiving messages. Bindings will be kept.")}
        confirmLabel={t("common.confirm")} busyLabel={t("common.saving")} busy={busy} onCancel={cancel} onConfirm={() => void save()} />
    </Modal>
  </>;
}
