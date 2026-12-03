import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { Check } from "lucide-react-native";
import { AppScrollView } from "../../components/AppScrollView";
import { TactilePressable } from "../../components/TactilePressable";
import { useTranslation } from "../../i18n";
import { radii, useTheme, useThemeStyles, type ThemeColors } from "../../theme";
import { SettingsRow, SettingsSelect, useAnchoredMenu } from "./SettingsSection";

export function ModelSettingsDropdown({ label, value, options, selected, disabled, onSelect, testID, title = label, optionRole = "radio", closeLabel, optionPrefix }: {
  label: string; value: string; options: { id: string; label: string }[]; selected: string; disabled: boolean;
  title?: string; optionRole?: "button" | "radio"; closeLabel?: string; optionPrefix?: string;
  onSelect: (id: string) => void; testID: string;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemeStyles(createStyles);
  const { menu, open, close } = useAnchoredMenu(options.length);
  return <>
    <SettingsRow label={label}><SettingsSelect value={value} accessibilityLabel={`${title}：${value}`}
      expanded={!!menu} disabled={disabled} onPress={open} testID={testID} /></SettingsRow>
    <Modal transparent visible={!!menu} animationType="fade" onRequestClose={close}>
      {menu ? <View style={StyleSheet.absoluteFill}>
        <Pressable accessibilityRole="button" accessibilityLabel={closeLabel ?? t("common.close")} onPress={close} style={StyleSheet.absoluteFill} />
        <View accessibilityRole={optionRole === "radio" ? "radiogroup" : undefined} accessibilityLabel={title} style={[styles.menu, menu]} testID={`${testID.replace(/-dropdown$/, "")}-options`}>
          <AppScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
            {options.map(option => <TactilePressable key={option.id} testID={optionPrefix ? `${optionPrefix}-${option.id}` : undefined} accessibilityRole={optionRole}
              accessibilityLabel={`${title}：${option.label}${optionRole === "button" && selected === option.id ? t("model.selected") : ""}`} accessibilityState={optionRole === "radio" ? { checked: selected === option.id } : undefined}
              selected={selected === option.id} onPress={() => { close(); onSelect(option.id); }}
              variant="plain" scaleTo={1} faceStyle={styles.option}>
              <Text numberOfLines={1} style={[styles.optionText, selected === option.id && styles.selected]}>{option.label}</Text>
              {selected === option.id ? <Check size={16} strokeWidth={1.8} color={colors.text} /> : null}
            </TactilePressable>)}
          </AppScrollView>
        </View>
      </View> : null}
    </Modal>
  </>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  menu: { position: "absolute", overflow: "hidden", minWidth: 160, padding: 6, borderWidth: 1, borderColor: colors.line, borderRadius: radii.card, backgroundColor: colors.panel, shadowColor: "#000000", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.16, shadowRadius: 14, elevation: 8 },
  option: { minHeight: 36, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingHorizontal: 12, borderRadius: radii.control },
  optionText: { flex: 1, color: colors.text, fontSize: 14, lineHeight: 20 }, selected: { fontWeight: "600" },
});
