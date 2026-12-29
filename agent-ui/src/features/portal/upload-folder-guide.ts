import { useEffect, useRef, useState } from "react";
import type { Attachment } from "@assistant-ui/react";
import type { UploadFailureCode } from "./portal-attachment-upload";

export type GuidedAttachment = Attachment & { uploadFailureCode?: UploadFailureCode };
export type UploadGuideReason = "folder" | "too-large" | "slow" | "failed";
export type UploadGuide = { attachment: GuidedAttachment; reason: UploadGuideReason };

/** Below this size an interrupted upload is a network blip, and retrying is the better advice. */
const LARGE_UPLOAD_BYTES = 5 * 1024 * 1024;
const SLOW_CHECK_AFTER_MS = 20_000;
/** The server ends an upload request after 5 minutes, so a longer projection is unlikely to finish. */
const SLOW_TOTAL_MS = 4 * 60_000;

const droppedFolders = new Set<string>();
const fileKey = (file: File) => `${file.name}\n${file.size}\n${file.lastModified}`;

/** Browsers hand a dropped folder over as an ordinary File; only the drop event itself can tell them apart. */
export function rememberDroppedFolders(transfer: DataTransfer | null): void {
  for (const item of Array.from(transfer?.items ?? [])) {
    if (item.kind !== "file" || !item.webkitGetAsEntry?.()?.isDirectory) continue;
    const file = item.getAsFile();
    if (file) droppedFolders.add(fileKey(file));
  }
}

type FailedUpload = { uploadFailureCode?: string; file?: File };

/** Reading a folder fails before anything is sent, which looks like a network error on a 0-byte file. */
export function isFolderUpload({ file, uploadFailureCode }: FailedUpload): boolean {
  return !!file && (droppedFolders.has(fileKey(file)) || (file.size === 0 && uploadFailureCode === "network"));
}

export function isEmptyFileUpload(attachment: FailedUpload): boolean {
  return attachment.file?.size === 0 && attachment.uploadFailureCode === "request" && !isFolderUpload(attachment);
}

export function failedUploadGuideReason(attachment: GuidedAttachment): UploadGuideReason | null {
  if (attachment.status.type !== "incomplete" || !attachment.file) return null;
  if (isFolderUpload(attachment)) return "folder";
  const code = attachment.uploadFailureCode;
  if (code === "too-large") return "too-large";
  if (code === "timeout") return "failed";
  return code === "network" && attachment.file.size >= LARGE_UPLOAD_BYTES ? "failed" : null;
}

export function isSlowUpload(elapsedMs: number, progress: number, bytes: number): boolean {
  if (elapsedMs < SLOW_CHECK_AFTER_MS || bytes < LARGE_UPLOAD_BYTES || progress >= 0.99) return false;
  return progress <= 0 || elapsedMs / progress > SLOW_TOTAL_MS;
}

/** The first attachment that is better read from the user's computer than uploaded. */
export function useUploadGuide(attachments: readonly Attachment[]): { guide: UploadGuide | null; keepUploading(id: string): void } {
  const startedAt = useRef(new Map<string, number>());
  const [slowIds, setSlowIds] = useState<ReadonlySet<string>>(new Set());
  const [keptIds, setKeptIds] = useState<ReadonlySet<string>>(new Set());
  const latest = useRef(attachments);
  latest.current = attachments;
  const uploading = attachments.some(item => item.status.type === "running");

  useEffect(() => {
    const onDrop = (event: DragEvent) => rememberDroppedFolders(event.dataTransfer);
    window.addEventListener("drop", onDrop, true);
    return () => window.removeEventListener("drop", onDrop, true);
  }, []);

  useEffect(() => {
    if (!uploading) {
      startedAt.current.clear();
      setSlowIds(old => old.size ? new Set() : old);
      setKeptIds(old => old.size ? new Set() : old);
      return;
    }
    const check = () => {
      const now = Date.now();
      const running = new Set<string>();
      for (const { id, status, file } of latest.current) {
        if (status.type !== "running") continue;
        running.add(id);
        const started = startedAt.current.get(id);
        if (started === undefined) startedAt.current.set(id, now);
        // Once shown, the hint stays for this upload so it does not flicker with the speed.
        else if (isSlowUpload(now - started, status.progress, file?.size ?? 0)) setSlowIds(old => old.has(id) ? old : new Set(old).add(id));
      }
      for (const id of startedAt.current.keys()) if (!running.has(id)) startedAt.current.delete(id);
    };
    check();
    const timer = window.setInterval(check, 2000);
    return () => window.clearInterval(timer);
  }, [uploading]);

  let guide: UploadGuide | null = null;
  for (const attachment of attachments as readonly GuidedAttachment[]) {
    const reason = failedUploadGuideReason(attachment);
    if (reason) { guide = { attachment, reason }; break; }
    if (!guide && attachment.status.type === "running" && slowIds.has(attachment.id) && !keptIds.has(attachment.id)) guide = { attachment, reason: "slow" };
  }
  return { guide, keepUploading: id => setKeptIds(old => new Set(old).add(id)) };
}
