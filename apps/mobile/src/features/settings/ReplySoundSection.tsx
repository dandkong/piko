import { useReplySound } from "../chat/reply-sound";
import { useTranslation } from "../../i18n";
import { Switch } from "../../components/Switch";
import { SettingsRow } from "./SettingsSection";

/** Only the switch is pressable; enabling plays a preview so the sound is recognisable. */
export function ReplySoundSection() {
  const { enabled, setEnabled } = useReplySound();
  const { t } = useTranslation();
  return (
    <SettingsRow label={t("settings.replySound")}>
      <Switch value={enabled} onValueChange={setEnabled} label={t("settings.replySound")} testID="reply-sound-switch" />
    </SettingsRow>
  );
}
