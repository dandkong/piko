import { useEffect, useState } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { FileText } from "lucide-react-native";
import type { FilePreviewKind } from "../../../../shared/file-preview";
import { API_URL, apiFetch, authHeaders, readJson } from "../api/client";
import { ApiError, errorMessage } from "../api/errors";
import { useTranslation } from "../i18n";
import { useTheme } from "../theme";
import { ContentPreviewPanel } from "./ContentPreviewPanel";
import { ErrorNotice } from "./ErrorNotice";
import { FloatingPanel } from "./FloatingPanel";

/** Both sources supply scoped API paths; downloads and file access remain feature-owned. */
export function FilePreviewPanel({ file, onClose, closeLabel, testID }: {
  file?: { name: string; format: FilePreviewKind | "image" | null; url: string };
  onClose: () => void; closeLabel: string; testID: string;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ url: string; content?: string; error?: string }>();
  const [imageError, setImageError] = useState(false);
  useEffect(() => {
    setResult(undefined);
    setImageError(false);
    if (!file?.format || file.format === "image") return;
    const controller = new AbortController();
    void apiFetch(file.url, { signal: controller.signal })
      .then(response => readJson<{ content: string }>(response))
      .then(value => { if (!controller.signal.aborted) setResult({ url: file.url, content: value.content }); })
      .catch(value => {
        if (controller.signal.aborted) return;
        setResult({ url: file.url, error: value instanceof ApiError && value.status === 413 ? t("artifacts.tooLarge")
          : value instanceof ApiError && value.status === 404 ? t("artifacts.missing") : errorMessage(value, t("artifacts.readFailed"), t) });
      });
    return () => controller.abort();
  }, [file?.url, file?.format, revision, t]);
  const retry = () => setRevision(value => value + 1);
  if (file?.format === "image") {
    const uri = `${API_URL}${file.url}`;
    return <FloatingPanel open title={file.name} onClose={onClose} closeLabel={closeLabel} testID={testID} fixedContent>
      {imageError ? <View style={styles.error}><ErrorNotice title={t("common.contentFailed")}
        message={t("artifacts.readFailed")} onAction={retry} actionLabel={t("common.reloadContent")} /></View>
        : <Image key={`${file.url}:${revision}`} source={{ uri, headers: authHeaders(uri) }} accessibilityLabel={file.name}
          resizeMode="contain" style={styles.image} onError={() => setImageError(true)} testID={`${testID}-image`} />}
    </FloatingPanel>;
  }
  const current = result?.url === file?.url ? result : undefined;
  const unsupported = file && !file.format ? <View style={styles.unsupported} testID={`${testID.replace(/-panel$/, "")}-unsupported`}>
    <FileText size={28} strokeWidth={1.6} color={colors.muted} />
    <Text style={{ color: colors.text, fontSize: 17, fontWeight: "600" }}>{t("artifacts.unsupported")}</Text>
  </View> : undefined;
  const prefix = testID.replace(/-panel$/, "");
  return <ContentPreviewPanel open={!!file} title={file?.name} onClose={onClose} closeLabel={closeLabel}
    content={current?.content ?? ""} format={file?.format ?? "text"} loading={!!file?.format && !current}
    error={current?.error} onRetry={retry} fallback={unsupported} testID={testID} scrollTestID={`${prefix}-scroll`}
    markdownTestID={`${prefix.replace(/-preview$/, "")}-markdown-preview`} textTestID={`${prefix.replace(/-preview$/, "")}-text-preview`} />;
}
const styles = StyleSheet.create({
  image: { flex: 1, width: "100%" },
  error: { padding: 20 },
  unsupported: { alignItems: "flex-start", gap: 10, paddingVertical: 16 },
});
