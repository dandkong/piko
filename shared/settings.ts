import type { ModelSelection, RuntimeDescription, ThinkingLevel } from "./runtime";

/** mainModel is the workspace default, not the root assistant’s private selection. */
export type ModelSettingsSnapshot = {
  revision: string;
  mainModel: ModelSelection | null;
  backgroundModel: ModelSelection | null;
  /** Null means the background model also inherits the default thinking strength. */
  backgroundThinking: ThinkingLevel | null;
  currentModel: ModelSelection | null;
  availableModels: RuntimeDescription["models"];
};

export type SaveModelSettings = {
  baseRevision: string;
  mainModel: ModelSelection | null;
  /** Null means follow the workspace default, not a one-time copy. */
  backgroundModel: ModelSelection | null;
  /** Can override thinking while continuing to follow the default model. */
  backgroundThinking: ThinkingLevel | null;
};

export type SaveModelSettingsResult = {
  snapshot: ModelSettingsSnapshot;
  pendingConversations: number;
};

export type AssistantModelPreferences = {
  model: Pick<ModelSelection, "provider" | "model"> | null;
  thinking: ThinkingLevel | null;
};

export type AssistantModelSettings = {
  preferences: AssistantModelPreferences;
  effective: ModelSelection | null;
  mainModel: ModelSelection | null;
  availableModels: RuntimeDescription["models"];
};
