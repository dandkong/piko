import { Modal } from "react-native";
import { AnchoredMenuContent, type AnchoredMenuAction } from "../../components/AnchoredMenu";
import { useTranslation } from "../../i18n";
import { useTheme } from "../../theme";
import { SettingsRow, SettingsSelect, useAnchoredMenu } from "./SettingsSection";

/** Device-local appearance preference; model/runtime settings remain server-managed. */
export function AppearanceSection() {
  const { appearance, setAppearance } = useTheme();
  const { t } = useTranslation();
  const labels = { system: t("settings.appearanceSystem"), dark: t("settings.appearanceDark"), light: t("settings.appearanceLight") };
  const { menu, open, close } = useAnchoredMenu(3);
  const options: AnchoredMenuAction[] = (Object.keys(labels) as Array<keyof typeof labels>).map(value => ({
    id: value,
    label: labels[value],
    accessibilityLabel: t("settings.appearanceOption", { value: labels[value] }),
    selected: appearance === value,
    onPress: () => { close(); setAppearance(value); },
  }));
  return <>
    <SettingsRow label={t("settings.appearance")}>
      <SettingsSelect
        value={labels[appearance]}
        accessibilityLabel={t("settings.appearanceCurrent", { value: labels[appearance] })}
        expanded={!!menu}
        onPress={anchor => open(anchor)}
        testID="appearance-dropdown"
      />
    </SettingsRow>
    <Modal transparent visible={!!menu} animationType="fade" onRequestClose={close}>
      {menu ? <AnchoredMenuContent {...menu} closeLabel={t("settings.appearanceClose")}
        label={t("settings.appearanceChoose")} onClose={close} actions={options} testID="appearance-options" /> : null}
    </Modal>
  </>;
}
