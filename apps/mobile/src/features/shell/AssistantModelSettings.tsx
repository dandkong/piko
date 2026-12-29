import { useEffect, useState, type ReactNode } from "react";
import { StyleSheet, Text } from "react-native";
import type { ThinkingLevel } from "../../../../../shared/runtime";
import type { AssistantModelPreferences as Preferences, AssistantModelSettings as Snapshot } from "../../../../../shared/settings";
import { apiFetch, readJson } from "../../api/client";
import { useTranslation } from "../../i18n";
import { useThemeStyles, type ThemeColors } from "../../theme";
import { SettingsSection } from "../settings/SettingsSection";
import { ModelSettingsDropdown } from "../settings/ModelSettingsDropdown";

export function AssistantSettingsCard({ id, children }: { id?: string; children: ReactNode }) {
  const { t } = useTranslation();
  const styles = useThemeStyles(createStyles);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);
  const url = id === undefined ? undefined : `/api/assistants/${encodeURIComponent(id)}/model`;
  useEffect(() => {
    if (!url) return;
    let active = true;
    setError("");
    setNotice("");
    void apiFetch(url, { timeoutMs: 10000 }).then(response => readJson<Snapshot>(response))
      .then(value => { if (active) setSnapshot(value); })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : t("assistant.loadFailed")); });
    return () => { active = false; };
  }, [url, reload]);
  const save = async (change: Partial<Preferences>) => {
    if (!url || busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await apiFetch(url, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change), timeoutMs: 10000 });
      const next = await readJson<Snapshot>(response);
      const before = snapshot?.preferences.thinking;
      const after = next.preferences.thinking;
      if (change.model !== undefined && before && after && before !== after)
        setNotice(t("model.thinkingAdjusted", { before: t(`thinking.${before}`), after: t(`thinking.${after}`) }));
      setSnapshot(next);
    } catch (e) { setError(e instanceof Error ? e.message : t("assistant.saveFailed")); }
    finally { setBusy(false); }
  };
  const modelLabel = (selection: Preferences["model"]) => {
    if (!selection) return t("model.notSelected");
    const model = snapshot?.availableModels.find(m => m.provider === selection.provider && m.id === selection.model);
    return model ? `${model.name} · ${model.provider}` : `${selection.provider} / ${selection.model}`;
  };
  const model = snapshot?.availableModels.find(m => m.provider === snapshot.effective?.provider && m.id === snapshot.effective?.model);
  const levels = model?.thinkingLevels ?? [];
  const preference = snapshot?.preferences;
  const modelOptions = snapshot?.availableModels.map((m, index) => ({ id: String(index), label: `${m.name} · ${m.provider}` })) ?? [];
  const modelIndex = snapshot?.availableModels.findIndex(m => m.provider === preference?.model?.provider && m.id === preference?.model?.model) ?? -1;
  const thinking = preference?.thinking;

  const thinkingValue = thinking ? t(`thinking.${thinking}`) : snapshot?.effective?.thinking ? t(`thinking.${snapshot.effective.thinking}`) : t("model.notSelected");
  return <>
    <SettingsSection testID="assistant-fields">
      {children}
      {snapshot && preference ? [
        <ModelSettingsDropdown key="model" label={t("model.model")} testID="assistant-model-dropdown" disabled={busy}
          value={preference.model ? modelLabel(preference.model) : t("assistant.useDefault")}
          selected={preference.model ? String(modelIndex) : "default"}
          options={[{ id: "default", label: t("assistant.useDefault") }, ...modelOptions]}
          onSelect={value => { const m = snapshot.availableModels[Number(value)]; void save({ model: value === "default" ? null : { provider: m.provider, model: m.id } }); }} />,
        <ModelSettingsDropdown key="thinking" label={t("model.thinking")} testID="assistant-thinking-dropdown" disabled={busy}
          value={thinking ? (!levels.includes(thinking) ? t("assistant.unsupportedThinking", { value: thinkingValue, effective: snapshot.effective?.thinking ? t(`thinking.${snapshot.effective.thinking}`) : t("model.notSelected") }) : thinkingValue) : t("assistant.useDefault")}
          selected={thinking ?? "default"} options={[{ id: "default", label: t("assistant.useDefault") }, ...levels.map(level => ({ id: level, label: t(`thinking.${level}`) }))]}
          onSelect={value => void save({ thinking: value === "default" ? null : value as ThinkingLevel })} />
      ] : null}
    </SettingsSection>
    {notice ? <Text style={styles.notice}>{notice}</Text> : null}
    {error ? <Text accessibilityLiveRegion="polite" style={styles.error} onPress={!snapshot ? () => setReload(n => n + 1) : undefined}>{error}{!snapshot ? ` · ${t("side.reload")}` : ""}</Text> : null}
  </>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  notice: { marginHorizontal: 20, color: colors.muted },
  error: { marginHorizontal: 20, color: colors.danger },
});
