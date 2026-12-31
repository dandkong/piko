import { getSupportedThinkingLevels } from "@earendil-works/pi-ai";
import { compatibleThinking } from "../../shared/thinking";
import type { ModelSelection, ThinkingLevel } from "../../shared/runtime";
import type { AssistantModelPreferences, AssistantModelSettings } from "../../shared/settings";
import { AssistantError, type AssistantRecord } from "./assistants";
import type { WorkspaceModelConfig } from "./model-config";
import { availableModelChoices } from "./settings";

const levels = new Set<ThinkingLevel>(["off", "minimal", "low", "medium", "high", "xhigh", "max"]);

export function readAssistantModelPatch(input: unknown): Partial<AssistantModelPreferences> {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new AssistantError("Invalid model settings.", 422);
  const { model, thinking } = input as Record<string, unknown>;
  const keys = Object.keys(input);
  if (!keys.length || keys.some(key => key !== "model" && key !== "thinking")) throw new AssistantError("Invalid model settings.", 422);
  const patch: Partial<AssistantModelPreferences> = {};
  if (keys.includes("model")) {
    const value = model as Record<string, unknown> | null;
    if (value !== null && (!value || typeof value.provider !== "string" || !value.provider || typeof value.model !== "string" || !value.model))
      throw new AssistantError("Invalid model selection.", 422);
    patch.model = value === null ? null : { provider: value.provider as string, model: value.model as string };
  }
  if (keys.includes("thinking")) {
    if (thinking !== null && !levels.has(thinking as ThinkingLevel)) throw new AssistantError("Invalid thinking level.", 422);
    patch.thinking = thinking as ThinkingLevel | null;
  }
  return patch;
}

export async function validateAssistantModelPatch(patch: Partial<AssistantModelPreferences>, config: WorkspaceModelConfig) {
  if (!patch.model) return;
  const { provider, model } = patch.model;
  const available = await config.models.getAvailable(provider);
  if (!available.some(item => item.id === model)) throw new AssistantError("The selected model is unavailable.", 422);
}

export function applyAssistantModelPatch(
  record: Pick<AssistantRecord, "model" | "thinking">,
  patch: Partial<AssistantModelPreferences>,
  config: WorkspaceModelConfig,
): boolean {
  const before = JSON.stringify({ model: record.model ?? null, thinking: record.thinking ?? null });
  if (patch.model === null) delete record.model;
  else if (patch.model) record.model = patch.model;
  if (patch.thinking === null) delete record.thinking;
  else if (patch.thinking !== undefined) record.thinking = patch.thinking;
  if (record.thinking !== undefined && (patch.model !== undefined || patch.thinking !== undefined)) {
    const identity = record.model ?? config.defaultModel;
    const model = identity && config.models.getModel(identity.provider, identity.model);
    if (model) record.thinking = compatibleThinking(getSupportedThinkingLevels(model), record.thinking);
  }
  const after = JSON.stringify({ model: record.model ?? null, thinking: record.thinking ?? null });
  return before !== after;
}

export async function assistantModelSettings(config: WorkspaceModelConfig, record: Pick<AssistantRecord, "model" | "thinking">): Promise<AssistantModelSettings> {
  const preferences = { model: record.model ?? null, thinking: record.thinking ?? null };
  const mainModel: ModelSelection | null = config.defaultModel ?? null;
  const identity = preferences.model ?? mainModel;
  const availableModels = await availableModelChoices(config);
  const model = identity && availableModels.find(model => model.provider === identity.provider && model.id === identity.model);
  const supported = model ? model.thinkingLevels : [];
  const defaultThinking = mainModel?.thinking ?? "off";
  const requested = preferences.thinking ?? defaultThinking;
  const thinking = compatibleThinking(supported, requested);
  return { mainModel, preferences, availableModels, effective: identity && { provider: identity.provider, model: identity.model, thinking } };
}
