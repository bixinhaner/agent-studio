import { useContext, useState } from "react";
import { ArrowRight, Bot, Folder, Monitor } from "lucide-react";
import { usePortalI18n } from "./i18n";
import { LocalWorkspaceContext } from "./workbench/LocalWorkspace";
import "./upload-folder-guide.css";

/** In the desktop app, asks where a new task should work when no folder can be chosen automatically. */
export function DesktopFolderGuide() {
  const { t } = usePortalI18n();
  const local = useContext(LocalWorkspaceContext);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!local?.desktop.needsFolder) return null;
  const { phase, chooseFolder } = local.desktop;
  const choose = async () => {
    setBusy(true); setFailed(false);
    try { await chooseFolder(); } catch { setFailed(true); } finally { setBusy(false); }
  };
  return <section className="upload-folder-guide" role="status">
    <div className="upload-folder-guide-art" aria-hidden="true">
      <span className="upload-folder-guide-computer"><Monitor size={40} strokeWidth={1.25} /><Folder size={15} /></span>
      <ArrowRight size={14} />
      <Bot size={24} strokeWidth={1.5} />
    </div>
    <div className="upload-folder-guide-text">
      <strong>{t(phase === "failed" ? "desktopApp.failedTitle" : "desktopApp.chooseTitle")}</strong>
      <p>{t(failed ? "desktopApp.chooseFailed" : phase === "failed" ? "desktopApp.failedBody" : "desktopApp.chooseBody")}</p>
    </div>
    <div className="upload-folder-guide-actions">
      <button type="button" disabled={busy} onClick={() => void local.select(null)}>{t("desktopApp.useCloud")}</button>
      <button type="button" className="is-primary" disabled={busy} onClick={() => void choose()}>{t(phase === "failed" ? "desktopApp.retry" : "desktopApp.chooseFolder")}</button>
    </div>
  </section>;
}
