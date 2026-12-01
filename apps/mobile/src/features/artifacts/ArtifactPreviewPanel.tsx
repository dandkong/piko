import { imagePreviewMime } from "../../../../../shared/file-preview";
import type { ArtifactEntry } from "../../../../../shared/artifacts";
import { FilePreviewPanel } from "../../components/FilePreviewPanel";
import { useTranslation } from "../../i18n";

export function ArtifactPreviewPanel({ file, onClose }: { file?: ArtifactEntry; onClose: () => void }) {
  const { t } = useTranslation();
  const path = encodeURIComponent(file?.path ?? "");
  const format = file?.preview ?? (file && imagePreviewMime(file.name) ? "image" : null);
  return <FilePreviewPanel file={file && { name: file.name, format,
    url: `/api/artifacts/${format === "image" ? "download" : "content"}?path=${path}` }}
    onClose={onClose} closeLabel={t("artifacts.closePreview")} testID="artifact-preview-panel" />;
}
