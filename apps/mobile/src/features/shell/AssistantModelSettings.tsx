import { useEffect, useRef, useState } from "react";
import { compatibleThinking } from "../../../../../shared/thinking";
import type { ThinkingLevel } from "../../../../../shared/runtime";
import type { AssistantModelPreferences as Preferences, AssistantModelSettings as Snapshot } from "../../../../../shared/settings";
import { apiFetch, readJson } from "../../api/client";
import { errorMessage } from "../../api/errors";
import { useTranslation } from "../../i18n";
import { ModelSettingsDropdown } from "../settings/ModelSettingsDropdown";

export function useAssistantModelSettings(id?: string) {
  const { t } = useTranslation();
  const translateRef = useRef(t);
  translateRef.current = t;
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [draft, setDraft] = useState<Preferences>({ model: null, thinking: null });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);
  const url = id === undefined ? undefined : `/api/assistants/${encodeURIComponent(id)}/model`;

  useEffect(() => {
    setSnapshot(undefined);
    setDraft({ model: null, thinking: null });
    setError("");
    setNotice("");
    if (!url) return;
    let active = true;
    void apiFetch(url, { timeoutMs: 10000 })
      .then(response => readJson<Snapshot>(response))
      .then(value => {
        if (!active) return;
        setSnapshot(value);
        setDraft(value.preferences);
      })
      .catch(cause => {
        if (active) setError(errorMessage(cause, translateRef.current("assistant.loadFailed"), translateRef.current));
      });
    return () => { active = false; };
  }, [url, reload]);

  const dirty = !!snapshot && (
    draft.model?.provider !== snapshot.preferences.model?.provider ||
    draft.model?.model !== snapshot.preferences.model?.model ||
    draft.thinking !== snapshot.preferences.thinking
  );

  const selectModel = (model: Preferences["model"]) => {
    if (!snapshot) return;
    const effectiveRef = model ?? snapshot.mainModel;
    const info = effectiveRef
      ? snapshot.availableModels.find(m => m.provider === effectiveRef.provider && m.id === effectiveRef.model)
      : undefined;
    const levels = info?.thinkingLevels ?? [];
    let nextThinking = draft.thinking;
    if (nextThinking !== null && levels.length > 0 && !levels.includes(nextThinking)) {
      const adjusted = compatibleThinking(levels, nextThinking);
      setNotice(translateRef.current("model.thinkingAdjusted", {
        before: translateRef.current(`thinking.${nextThinking}`),
        after: translateRef.current(`thinking.${adjusted}`),
      }));
      nextThinking = adjusted;
    } else {
      setNotice("");
    }
    setDraft({ model, thinking: nextThinking });
  };

  const selectThinking = (thinking: ThinkingLevel | null) => {
    setNotice("");
    setDraft(current => ({ ...current, thinking }));
  };

  return {
    snapshot,
    draft,
    dirty,
    error,
    notice,
    reload: () => setReload(n => n + 1),
    selectModel,
    selectThinking,
  };
}

export function AssistantModelRows({
  snapshot,
  draft,
  disabled,
  onSelectModel,
  onSelectThinking,
}: {
  snapshot: Snapshot;
  draft: Preferences;
  disabled: boolean;
  onSelectModel: (model: Preferences["model"]) => void;
  onSelectThinking: (thinking: ThinkingLevel | null) => void;
}) {
  const { t } = useTranslation();

  const modelLabel = (selection: Preferences["model"]) => {
    if (!selection) return t("model.notSelected");
    const found = snapshot.availableModels.find(m => m.provider === selection.provider && m.id === selection.model);
    return found ? `${found.name} · ${found.provider}` : `${selection.provider} / ${selection.model}`;
  };

  const effectiveRef = draft.model ?? snapshot.mainModel;
  const effectiveModel = effectiveRef
    ? snapshot.availableModels.find(m => m.provider === effectiveRef.provider && m.id === effectiveRef.model)
    : undefined;
  const levels = effectiveModel?.thinkingLevels ?? [];
  const modelOptions = snapshot.availableModels.map((m, index) => ({
    id: String(index),
    label: `${m.name} · ${m.provider}`,
  }));
  const modelIndex = snapshot.availableModels.findIndex(
    m => m.provider === draft.model?.provider && m.id === draft.model?.model,
  );
  const thinking = draft.thinking;
  const effectiveThinking = draft.model === null
    ? snapshot.mainModel?.thinking
    : levels.length > 0 && thinking
      ? compatibleThinking(levels, thinking)
      : snapshot.effective?.thinking;
  const effectiveThinkingLabel = effectiveThinking ? t(`thinking.${effectiveThinking}`) : t("model.notSelected");
  const thinkingLabel = thinking ? t(`thinking.${thinking}`) : effectiveThinkingLabel;

  return (
    <>
      <ModelSettingsDropdown
        label={t("model.model")}
        testID="assistant-model-dropdown"
        disabled={disabled || (modelOptions.length === 0 && draft.model === null)}
        value={draft.model ? modelLabel(draft.model) : t("assistant.useDefault")}
        selected={draft.model ? (modelIndex >= 0 ? String(modelIndex) : "") : "default"}
        options={[{ id: "default", label: t("assistant.useDefault") }, ...modelOptions]}
        onSelect={value => {
          if (value === "default") {
            onSelectModel(null);
            return;
          }
          const chosen = snapshot.availableModels[Number(value)];
          if (chosen) onSelectModel({ provider: chosen.provider, model: chosen.id });
        }}
      />
      <ModelSettingsDropdown
        label={t("model.thinking")}
        testID="assistant-thinking-dropdown"
        disabled={disabled || (levels.length === 0 && thinking === null)}
        value={
          thinking
            ? (!levels.includes(thinking)
              ? t("assistant.unsupportedThinking", { value: thinkingLabel, effective: effectiveThinkingLabel })
              : thinkingLabel)
            : t("assistant.useDefault")
        }
        selected={thinking ?? "default"}
        options={[
          { id: "default", label: t("assistant.useDefault") },
          ...levels.map(level => ({ id: level, label: t(`thinking.${level}`) })),
        ]}
        onSelect={value => onSelectThinking(value === "default" ? null : value as ThinkingLevel)}
      />
    </>
  );
}
