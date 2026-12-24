import { type FC, useContext, useMemo, useState } from "react";
import { AlertCircle, Copy, File, LoaderCircle, SquareArrowOutUpRight } from "lucide-react";
import { useAuiState } from "@assistant-ui/store";
import { localBridgeApi } from "../api";
import { usePortalI18n, type PortalMessageKey } from "../i18n";
import { LocalWorkspaceContext } from "./LocalWorkspace";
import { type LocalToolFile, localToolAttention, localToolFiles } from "./local-tool-parts";

const VISIBLE_FILES = 5;

export const LocalToolFileCard: FC<{ file: LocalToolFile }> = ({ file }) => {
  const local = useContext(LocalWorkspaceContext);
  const { t } = usePortalI18n();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<PortalMessageKey | null>(null);
  const [copied, setCopied] = useState(false);
  const headless = local?.devices?.find((device) => device.id === local.selection?.device_id)?.platform === "linux-cli";
  const threadId = local?.selection?.thread_id;

  const copyPath = async () => {
    try {
      await navigator.clipboard.writeText(file.path);
      setCopied(true);
      setError(null);
    } catch {
      setError("localTool.copyFailed");
    }
  };
  const openFile = async () => {
    if (!threadId) return;
    setOpening(true);
    setError(null);
    try {
      const out = await localBridgeApi<{ ok: boolean; error?: string; pending?: boolean }>(
        `/api/local-bridge/threads/${threadId}/open`,
        { method: "POST", json: { path: file.path } }
      );
      if (!out.ok) setError(out.pending ? "localTool.openPending" : "localTool.openFailed");
    } catch {
      setError("localTool.openFailed");
    } finally {
      setOpening(false);
    }
  };

  return (
    <div className="local-tool-card">
      <div className="local-tool-file">
        <File size={18} aria-hidden="true" />
        <strong title={file.path}>{file.path.split(/[\\/]/).pop()}</strong>
        {headless ? (
          <button type="button" onClick={() => void copyPath()}>
            {t(copied ? "common.copied" : "localTool.copyPath")}
            <Copy size={13} aria-hidden="true" />
          </button>
        ) : (
          <button type="button" onClick={() => void openFile()} disabled={opening || local?.offline || !threadId}>
            {t(opening ? "localTool.opening" : "localTool.openOnComputer")}
            <SquareArrowOutUpRight size={13} aria-hidden="true" />
          </button>
        )}
      </div>
      {error ? <p role="status">{t(error)}</p> : null}
    </div>
  );
};

/** Below the answer: files saved on the user's computer, and a notice when the computer holds the task up. */
export const LocalToolResults: FC = () => {
  const { t } = usePortalI18n();
  const content = useAuiState((s) => s.message.content) as readonly unknown[];
  const running = useAuiState((s) => (s.message as { status?: { type?: string } }).status?.type === "running");
  const files = useMemo(() => (running ? [] : localToolFiles(content)), [content, running]);
  const attention = useMemo(() => localToolAttention(content), [content]);
  const [showAll, setShowAll] = useState(false);
  if (files.length === 0 && !attention) return null;
  const visible = showAll ? files : files.slice(-VISIBLE_FILES);
  return (
    <div className="local-tool-results">
      {visible.map((file) => <LocalToolFileCard key={file.path} file={file} />)}
      {visible.length < files.length ? (
        <button type="button" className="local-tool-show-all" onClick={() => setShowAll(true)}>
          {t("localTool.showAllFiles", { count: files.length })}
        </button>
      ) : null}
      {attention ? (
        <p className="local-tool-attention" role="status">
          {attention === "waiting" && running
            ? <LoaderCircle size={15} className="local-spinner" aria-hidden="true" />
            : <AlertCircle size={15} aria-hidden="true" />}
          {t(attention === "waiting" ? "localTool.waiting" : "localTool.failed")}
        </p>
      ) : null}
    </div>
  );
};
