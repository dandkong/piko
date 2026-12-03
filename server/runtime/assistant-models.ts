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

export async function assistantModelSettings(config: WorkspaceModelConfig, record: Pick<AssistantRecord, "model" | "thinking">): Promise<AssistantModelSettings> {
  const preferences = { model: record.model ?? null, thinking: record.thinking ?? null };
  const mainModel: ModelSelection | null = config.main ?? null;
  const identity = preferences.model ?? mainModel;
  const availableModels = await availableModelChoices(config);
  const model = identity && availableModels.find(model => model.provider === identity.provider && model.id === identity.model);
  const supported = model ? model.thinkingLevels : [];
  const defaultThinking = mainModel?.thinking ?? "off";
  const requested = preferences.thinking ?? defaultThinking;
  const thinking = supported.includes(requested) ? requested : supported.includes(defaultThinking) ? defaultThinking : supported[0] ?? "off";
  return { mainModel, preferences, availableModels, effective: identity && { provider: identity.provider, model: identity.model, thinking } };
}
