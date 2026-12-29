import { useContext } from "react";
import { ArrowRight, Bot, FileText, Folder, Monitor } from "lucide-react";
import { THREAD_ATTACHMENT_MAX_BYTES } from "./attachment-upload-messages";
import { usePortalI18n } from "./i18n";
import type { UploadGuide } from "./upload-folder-guide";
import { LocalWorkspaceContext, OPEN_LOCAL_FOLDERS_EVENT } from "./workbench/LocalWorkspace";
import "./upload-folder-guide.css";

/** Offers the computer folder when a file cannot reasonably be uploaded. */
export function UploadFolderGuide({ guide, onUseFolder, onRetry, onRemove, onKeepUploading }: {
  guide: UploadGuide;
  /** Swaps the attachment for its name, so the sentence still works and nothing blocks sending. */
  onUseFolder(): void;
  onRetry(): void;
  onRemove(): void;
  onKeepUploading(): void;
}) {
  const { t } = usePortalI18n();
  const local = useContext(LocalWorkspaceContext);
  if (!local) return null;
  const { reason } = guide;
  const title = reason === "folder" ? t("uploadGuide.folderTitle")
    : reason === "too-large" ? t("uploadGuide.tooLargeTitle", { limit: `${THREAD_ATTACHMENT_MAX_BYTES / (1024 * 1024)} MB` })
      : reason === "slow" ? t("uploadGuide.slowTitle") : t("uploadGuide.failedTitle");
  const body = local.selection ? t("uploadGuide.selectedBody", { folder: local.selection.label })
    : local.devices.length ? t("uploadGuide.connectedBody") : t("uploadGuide.firstBody");
  // Switching folders is not possible while an answer is running.
  const blocked = !local.selection && local.running;
  const openFolder = () => {
    onUseFolder();
    if (local.selection) return;
    if (local.devices.length) window.dispatchEvent(new Event(OPEN_LOCAL_FOLDERS_EVENT));
    else local.begin({ name: guide.attachment.name, folder: reason === "folder" });
  };
  const [otherLabel, other] = reason === "slow" ? [t("uploadGuide.keepUploading"), onKeepUploading]
    : reason === "failed" ? [t("uploadGuide.retry"), onRetry] : [t("uploadGuide.remove"), onRemove];
  return <section className="upload-folder-guide" role="status">
    <div className="upload-folder-guide-art" aria-hidden="true">
      <span className="upload-folder-guide-computer"><Monitor size={40} strokeWidth={1.25} />{reason === "folder" ? <Folder size={15} /> : <FileText size={15} />}</span>
      <ArrowRight size={14} />
      <Bot size={24} strokeWidth={1.5} />
    </div>
    <div className="upload-folder-guide-text">
      <strong>{title}</strong>
      <p>{body}{blocked ? ` ${t("localWorkspace.runningHint")}` : ""}</p>
    </div>
    <div className="upload-folder-guide-actions">
      <button type="button" onClick={other}>{otherLabel}</button>
      <button type="button" className="is-primary" disabled={blocked} onClick={openFolder}>{t("uploadGuide.useFolder")}</button>
    </div>
  </section>;
}
