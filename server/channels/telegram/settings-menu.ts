import type { ModelSettingsSnapshot, SaveModelSettings } from "../../../shared/settings";
import { compatibleThinking } from "../../../shared/thinking";
import { modelText } from "./command-format";
import { modelPicker, type View } from "./model-picker";

const fields = {
  defaultModel: "Default model",
  defaultThinking: "Default thinking",
  backgroundModel: "Background model",
  backgroundThinking: "Background thinking",
};

export function settingsHome(token: string, settings: ModelSettingsSnapshot): View {
  const { mainModel, backgroundModel, backgroundThinking, availableModels } = settings;
  const background = backgroundModel ? modelText(backgroundModel, availableModels)
    : backgroundThinking ? `Default model • ${backgroundThinking}` : "Follows default";
  return {
    text: ["Workspace settings", `Default: ${modelText(mainModel, availableModels)}`, `Background: ${background}`].join("\n"),
    buttons: Object.entries(fields).map(([key, text]) => [{ text, callbackData: `p:${token}:${key}` }]),
  };
}

/** Only actions issued for this message are accepted. Keep the displayed revision until save. */
export function settingsAction(token: string, settings: ModelSettingsSnapshot, action: string): View | SaveModelSettings {
  if (action === "settings") return settingsHome(token, settings);
  const [field, ...parts] = action.split(":");
  const [choice, index] = parts;
  const { revision, mainModel, backgroundModel, backgroundThinking, availableModels: models } = settings;
  const background = field === "backgroundModel" || field === "backgroundThinking";
  const thinking = field === "defaultThinking" || field === "backgroundThinking";
  const explicit = background ? backgroundModel : mainModel;
  const selection = background && !backgroundModel && mainModel && backgroundThinking
    ? { ...mainModel, thinking: backgroundThinking } : explicit ?? mainModel ?? undefined;
  const draft = { baseRevision: revision, mainModel, backgroundModel, backgroundThinking };

  if (choice === "default") {
    // As in the app, returning the whole background model to default clears its thinking override too.
    return { ...draft, backgroundModel: null, backgroundThinking: null };
  }
  if (choice === "model") {
    const model = models[Number(index)]!;
    const next = { provider: model.provider, model: model.id,
      thinking: compatibleThinking(model.thinkingLevels, selection?.thinking) };
    return background ? { ...draft, backgroundModel: next, backgroundThinking: null } : { ...draft, mainModel: next };
  }
  if (choice === "think") {
    const model = models.find(item => item.provider === selection?.provider && item.id === selection?.model)!;
    const level = model.thinkingLevels[Number(index)]!;
    if (!background) return { ...draft, mainModel: { ...mainModel!, thinking: level } };
    return backgroundModel ? { ...draft, backgroundModel: { ...backgroundModel, thinking: level } }
      : { ...draft, backgroundThinking: level };
  }

  const preferences = { model: explicit, thinking: explicit?.thinking ?? (background ? backgroundThinking : null) };
  const view = modelPicker({
    token, field, kind: thinking ? "thinking" : "models", description: { selection, preferences, models },
    allowDefault: background && (!thinking || !backgroundModel),
  }, parts.join(":"));
  view.buttons.push([{ text: "Back to settings", callbackData: `p:${token}:settings` }]);
  return { text: `Workspace settings · ${fields[field as keyof typeof fields]}\n${view.text}`, buttons: view.buttons };
}
