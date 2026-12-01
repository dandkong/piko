import { Switch, Text, View } from "react-native";
import { useReplySound } from "../chat/reply-sound";
import { useTranslation } from "../../i18n";
import { useTheme } from "../../theme";

export function ReplySoundSection() {
  const { enabled, setEnabled } = useReplySound();
  const { t } = useTranslation();
  const { colors } = useTheme();
  return <View style={{ marginHorizontal: 20, gap: 8, paddingTop: 4 }} testID="reply-sound-section">
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
      <Text style={{ color: colors.text, fontSize: 15, flexShrink: 1 }}>{t("settings.replySound")}</Text>
      <Switch accessibilityLabel={t("settings.replySound")} value={enabled} onValueChange={setEnabled} testID="reply-sound-switch" />
    </View>
    <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 19 }}>{t("settings.replySoundHint")}</Text>
  </View>;
}
