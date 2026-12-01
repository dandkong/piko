import { useMemo, type ComponentRef } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { Check } from "lucide-react-native";
import type { ModelSelection, ThinkingLevel } from "../../../../../shared/runtime";
import type { ModelSettingsSnapshot } from "../../../../../shared/settings";
import { AppScrollView } from "../../components/AppScrollView";
import { TactilePressable } from "../../components/TactilePressable";
import { useTranslation } from "../../i18n";
import { radii, useTheme, useThemeStyles, type ThemeColors, type ThemeStateColors } from "../../theme";
import { SettingsRow, SettingsSelect, SettingsSection, useAnchoredMenu } from "./SettingsSection";

type ModelInfo = ModelSettingsSnapshot["availableModels"][number];
type Role = "main" | "background";

function sameModel(a: ModelSelection | null, b: ModelSelection | null) {
  return !!a && !!b && a.provider === b.provider && a.model === b.model;
}

function selectedInfo(selection: ModelSelection | null, models: ModelSettingsSnapshot["availableModels"]) {
  if (!selection) return undefined;
  return models.find(model => model.provider === selection.provider && model.id === selection.model);
}

function modelLabel(selection: ModelSelection | null, models: ModelSettingsSnapshot["availableModels"], notSelected: string) {
  if (!selection) return notSelected;
  const model = selectedInfo(selection, models);
  return model ? `${model.name} · ${model.provider}` : `${selection.provider} / ${selection.model}`;
}

function defaultThinking(model: ModelInfo, preferred?: ThinkingLevel) {
  return preferred && model.thinkingLevels.includes(preferred)
    ? preferred
    : model.thinkingLevels.includes("off") ? "off" : model.thinkingLevels[0] ?? "off";
}

function ModelDropdown({ role, selection, mainModel, models, disabled, onSelect }: {
  role: Role;
  selection: ModelSelection | null;
  mainModel: ModelSelection | null;
  models: ModelSettingsSnapshot["availableModels"];
  disabled: boolean;
  onSelect: (selection: ModelSelection | null) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles();

  const followsMain = role === "background" && selection === null;
  const title = t(role === "main" ? "model.main" : "model.background");
  const value = followsMain
    ? mainModel ? t("model.followValue", { value: modelLabel(mainModel, models, t("model.notSelected")) }) : t("model.followMissing")
    : modelLabel(selection, models, t("model.notSelected"));
  const menuOptions = useMemo(() => [
    ...(role === "background" ? [{ id: "follow-main", label: t("model.follow"), selection: null as ModelSelection | null }] : []),
    ...models.map(model => ({
      id: `${model.provider}/${model.id}`,
      label: `${model.name} · ${model.provider}`,
      selection: { provider: model.provider, model: model.id } as ModelSelection,
    })),
  ], [models, role, t]);
  const { menu, open, close } = useAnchoredMenu(menuOptions.length);

  return <>
    <SettingsRow label={t("model.model")}>
      <SettingsSelect value={value} accessibilityLabel={`${title}：${value}`} expanded={!!menu}
        disabled={disabled} onPress={open} testID={`${role}-model-dropdown`} />
    </SettingsRow>
    <Modal transparent visible={!!menu} animationType="fade" onRequestClose={close}>
      {menu ? <View style={StyleSheet.absoluteFill}>
        <Pressable accessibilityRole="button" accessibilityLabel={t("model.closeList")}
          onPress={close} style={StyleSheet.absoluteFill} />
        <View testID={`${role}-model-options`} style={[styles.dropdownMenu, menu]}>
          <AppScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
            {menuOptions.map(option => {
              const active = option.selection === null
                ? followsMain
                : sameModel(selection, option.selection);
              return <View key={option.id}>
                <TactilePressable accessibilityRole="button" accessibilityLabel={`${title}：${option.label}${active ? t("model.selected") : ""}`}
                  selected={active} onPress={() => { close(); onSelect(option.selection); }}
                  variant="plain" scaleTo={1} faceStyle={styles.dropdownOption}>
                  <Text numberOfLines={1} style={[styles.dropdownOptionText, active && styles.dropdownOptionSelected]}>{option.label}</Text>
                  {active ? <Check size={16} strokeWidth={1.8} color={colors.text} /> : null}
                </TactilePressable>
              </View>;
            })}
          </AppScrollView>
        </View>
      </View> : null}
    </Modal>
  </>;
}

function ThinkingDropdown({ role, model, selected, onSelect }: {
  role: Role;
  model?: ModelInfo;
  selected?: ThinkingLevel;
  onSelect: (level: ThinkingLevel) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles();
  const levels = model?.thinkingLevels ?? [];
  const selectedLevel = selected && levels.includes(selected) ? selected : levels[0];
  const title = t("model.thinkingTitle", { value: t(role === "main" ? "model.main" : "model.background") });
  const { menu, open, close } = useAnchoredMenu(levels.length);
  const value = !model ? t("model.chooseFirst") : !levels.length ? t("model.noOptions") : selectedLevel ? t(`thinking.${selectedLevel}`) : t("model.chooseThinking");


  return <>
    <SettingsRow label={t("model.thinking")}>
      <SettingsSelect value={value} accessibilityLabel={`${title}：${value}`} expanded={!!menu}
        disabled={!model || !levels.length} onPress={open} testID={`${role}-thinking-dropdown`} />
    </SettingsRow>
    <Modal transparent visible={!!menu} animationType="fade" onRequestClose={close}>
      {menu ? <View style={StyleSheet.absoluteFill}>
        <Pressable accessibilityRole="button" accessibilityLabel={t("model.closeThinking")}
          onPress={close} style={StyleSheet.absoluteFill} />
        <View accessibilityRole="radiogroup" accessibilityLabel={title} testID={`${role}-thinking-options`}
          style={[styles.dropdownMenu, menu]}>
          <AppScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
            {levels.map(level => {
              const active = selectedLevel === level;
              return <View key={level}>
                <TactilePressable testID={`${role}-thinking-option-${level}`} accessibilityRole="radio"
                  accessibilityLabel={`${title}：${t(`thinking.${level}`)}`} accessibilityState={{ checked: active }}
                  selected={active} onPress={() => { close(); onSelect(level); }}
                  variant="plain" scaleTo={1} faceStyle={styles.dropdownOption}>
                  <Text numberOfLines={1} style={[styles.dropdownOptionText, active && styles.dropdownOptionSelected]}>{t(`thinking.${level}`)}</Text>
                  {active ? <Check size={16} strokeWidth={1.8} color={colors.text} /> : null}
                </TactilePressable>
              </View>;
            })}
          </AppScrollView>
        </View>
      </View> : null}
    </Modal>
  </>;
}

export function SettingsModelsEditor({ snapshot, onChange }: {
  snapshot: ModelSettingsSnapshot;
  onChange: (mainModel: ModelSelection | null, backgroundModel: ModelSelection | null, backgroundThinking: ThinkingLevel | null) => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const mainInfo = selectedInfo(snapshot.mainModel, snapshot.availableModels);
  const explicitBackground = snapshot.backgroundModel;
  const effectiveBackground = explicitBackground ?? snapshot.mainModel;
  const backgroundInfo = selectedInfo(effectiveBackground, snapshot.availableModels);
  const mainThinking = mainInfo ? defaultThinking(mainInfo, snapshot.mainModel?.thinking) : undefined;
  const backgroundThinking = backgroundInfo
    ? defaultThinking(backgroundInfo, explicitBackground?.thinking ?? snapshot.backgroundThinking ?? snapshot.mainModel?.thinking)
    : undefined;

  const selectModel = (role: Role, model: ModelInfo | null) => {
    if (role === "main") {
      if (!model) return;
      const mainModel = { provider: model.provider, model: model.id, thinking: defaultThinking(model, mainThinking) };
      const nextBackgroundThinking = !snapshot.backgroundModel && snapshot.backgroundThinking &&
        !model.thinkingLevels.includes(snapshot.backgroundThinking) ? null : snapshot.backgroundThinking;
      onChange(mainModel, snapshot.backgroundModel, nextBackgroundThinking);
      return;
    }
    if (!model) {
      onChange(snapshot.mainModel, null, null);
      return;
    }
    const thinking = defaultThinking(model, backgroundThinking);
    onChange(snapshot.mainModel, { provider: model.provider, model: model.id, thinking }, null);
  };

  const selectThinking = (role: Role, thinking: ThinkingLevel) => {
    if (role === "main" && snapshot.mainModel)
      onChange({ ...snapshot.mainModel, thinking }, snapshot.backgroundModel, snapshot.backgroundThinking);
    else if (role === "background") {
      if (snapshot.backgroundModel)
        onChange(snapshot.mainModel, { ...snapshot.backgroundModel, thinking }, null);
      else onChange(snapshot.mainModel, null, thinking);
    }
  };

  return <View style={styles.content} testID="settings-home">
    <ModelSection title={t("model.main")} role="main" selection={snapshot.mainModel} mainModel={snapshot.mainModel}
      models={snapshot.availableModels} model={mainInfo} thinking={mainThinking}
      onModel={model => selectModel("main", model)} onThinking={thinking => selectThinking("main", thinking)} />
    <ModelSection title={t("model.background")} role="background" selection={explicitBackground} mainModel={snapshot.mainModel}
      models={snapshot.availableModels} model={backgroundInfo} thinking={backgroundThinking}
      onModel={model => selectModel("background", model)} onThinking={thinking => selectThinking("background", thinking)} />
    {!snapshot.availableModels.length ? <Text style={styles.notice}>
      {t("model.empty")}
    </Text> : null}
  </View>;
}

function ModelSection({ title, role, selection, mainModel, models, model, thinking, onModel, onThinking }: {
  title: string;
  role: Role;
  selection: ModelSelection | null;
  mainModel: ModelSelection | null;
  models: ModelSettingsSnapshot["availableModels"];
  model?: ModelInfo;
  thinking?: ThinkingLevel;
  onModel: (model: ModelInfo | null) => void;
  onThinking: (thinking: ThinkingLevel) => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  return <SettingsSection title={title} testID={`${role}-model-section`}>
    <ModelDropdown role={role} selection={selection} mainModel={mainModel} models={models} disabled={role === "main" && models.length === 0}
      onSelect={value => onModel(value ? models.find(model => model.provider === value.provider && model.id === value.model) ?? null : null)} />
    <ThinkingDropdown role={role} model={model} selected={thinking} onSelect={onThinking} />
  </SettingsSection>;
}

function useStyles() {
  return useThemeStyles(createStyles);
}

function createStyles(colors: ThemeColors, _stateColors: ThemeStateColors) {
  return StyleSheet.create({
  content: { paddingTop: 4, paddingBottom: 20, gap: 20 },
  dropdownMenu: { position: "absolute", overflow: "hidden", minWidth: 160, padding: 6, borderWidth: 1, borderColor: colors.line, borderRadius: radii.card, backgroundColor: colors.panel, shadowColor: "#000000", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.16, shadowRadius: 14, elevation: 8 },
  dropdownOption: { minHeight: 36, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingHorizontal: 12, borderRadius: radii.control },
  dropdownOptionText: { flex: 1, color: colors.text, fontSize: 14, lineHeight: 20 },
  dropdownOptionSelected: { fontWeight: "600" },
  note: { color: colors.muted, fontSize: 12, lineHeight: 19 },
  notice: { marginHorizontal: 20, color: colors.muted, fontSize: 12, lineHeight: 19 },
  });
}
