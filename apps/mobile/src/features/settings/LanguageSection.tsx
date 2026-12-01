import { Modal } from "react-native";
import { AnchoredMenuContent, type AnchoredMenuAction } from "../../components/AnchoredMenu";
import { useLanguage, useTranslation, type LanguagePreference } from "../../i18n";
import { SettingsRow, SettingsSelect, useAnchoredMenu } from "./SettingsSection";

export function LanguageSection() {
  const { preference, setPreference } = useLanguage();
  const { t } = useTranslation();
  const labels: Record<LanguagePreference, string> = {
    system: t("language.system"), "zh-CN": t("language.chinese"), en: t("language.english"),
  };
  const { menu, open, close } = useAnchoredMenu(3);
  const options: AnchoredMenuAction[] = (["system", "zh-CN", "en"] as const).map(value => ({
    id: value, label: labels[value], accessibilityLabel: labels[value], selected: preference === value,
    onPress: () => { close(); setPreference(value); },
  }));
  return <>
    <SettingsRow label={t("language.title")}>
      <SettingsSelect
        value={labels[preference]}
        accessibilityLabel={t("language.current", { value: labels[preference] })}
        expanded={!!menu}
        onPress={anchor => open(anchor)}
        testID="language-dropdown"
      />
    </SettingsRow>
    <Modal transparent visible={!!menu} animationType="fade" onRequestClose={close}>
      {menu ? <AnchoredMenuContent {...menu} closeLabel={t("language.close")} label={t("language.choose")}
        onClose={close} actions={options} testID="language-options" /> : null}
    </Modal>
  </>;
}
