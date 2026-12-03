import { useMemo, type ComponentRef } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { ModelSelection, ThinkingLevel } from "../../../../../shared/runtime";
import type { ModelSettingsSnapshot } from "../../../../../shared/settings";
import { AppScrollView } from "../../components/AppScrollView";
import { useTranslation } from "../../i18n";
import { useThemeStyles, type ThemeColors, type ThemeStateColors } from "../../theme";
import { SettingsSection } from "./SettingsSection";

import { ModelSettingsDropdown } from "./ModelSettingsDropdown";

type ModelInfo = ModelSettingsSnapshot["availableModels"][number];
type Role = "main" | "background";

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
  return <ModelSettingsDropdown label={t("model.model")} title={title} value={value}
    testID={`${role}-model-dropdown`} optionRole="button" closeLabel={t("model.closeList")} disabled={disabled}
    options={menuOptions} selected={followsMain ? "follow-main" : selection ? `${selection.provider}/${selection.model}` : ""}
    onSelect={id => { const option = menuOptions.find(option => option.id === id); if (option) onSelect(option.selection); }} />;
}

function ThinkingDropdown({ role, model, selected, onSelect }: {
  role: Role;
  model?: ModelInfo;
  selected?: ThinkingLevel;
  onSelect: (level: ThinkingLevel) => void;
}) {
  const { t } = useTranslation();
  const levels = model?.thinkingLevels ?? [];
  const selectedLevel = selected && levels.includes(selected) ? selected : levels[0];
  const title = t("model.thinkingTitle", { value: t(role === "main" ? "model.main" : "model.background") });
  const value = !model ? t("model.chooseFirst") : !levels.length ? t("model.noOptions") : selectedLevel ? t(`thinking.${selectedLevel}`) : t("model.chooseThinking");
  return <ModelSettingsDropdown label={t("model.thinking")} title={title} value={value}
    testID={`${role}-thinking-dropdown`} optionPrefix={`${role}-thinking-option`} closeLabel={t("model.closeThinking")}
    disabled={!model || !levels.length} selected={selectedLevel ?? ""}
    options={levels.map(level => ({ id: level, label: t(`thinking.${level}`) }))}
    onSelect={id => onSelect(id as ThinkingLevel)} />;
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
  note: { color: colors.muted, fontSize: 12, lineHeight: 19 },
  notice: { marginHorizontal: 20, color: colors.muted, fontSize: 12, lineHeight: 19 },
  });
}
