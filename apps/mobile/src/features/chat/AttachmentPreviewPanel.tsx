import { filePreviewKind, imagePreviewMime } from "../../../../../shared/file-preview";
import type { MessageAttachment } from "../../../../../shared/chat";
import { FilePreviewPanel } from "../../components/FilePreviewPanel";
import { useTranslation } from "../../i18n";
import { attachmentActionUrl } from "./api";

export function AttachmentPreviewPanel({ file, onClose }: { file?: MessageAttachment; onClose: () => void }) {
  const { t } = useTranslation();
  const name = file?.name ?? file?.id ?? "";
  const format = filePreviewKind(name) ?? (imagePreviewMime(name) ? "image" : null);
  return <FilePreviewPanel file={file && { name, format, url: attachmentActionUrl(file.url, format === "image" ? "image" : "preview") }}
    onClose={onClose} closeLabel={t("chat.closeAttachmentPreview")} testID="attachment-preview-panel" />;
}
