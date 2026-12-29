import { createContext, useContext, useEffect, useMemo, useSyncExternalStore } from "react";
import { usePortalI18n } from "./i18n";
import { type AttachmentDraft, listAttachmentDrafts, subscribeAttachmentDrafts } from "./inline-attachments";
import { hasInlineComposerRequest } from "./inline-references";

export const DRAFT_TTL_MS = 30 * 86400_000;

let draftKeys: ReadonlySet<string> = new Set();
let loading: Promise<void> | undefined;
const listeners = new Set<() => void>();

/** Skills selected by default are not something the user left behind. */
const isDraft = (draft: AttachmentDraft) =>
  Date.now() - draft.updatedAt <= DRAFT_TTL_MS && hasInlineComposerRequest(draft.text, draft.attachments.length);

function apply(entries: Iterable<readonly [string, AttachmentDraft]>) {
  let next: Set<string> | undefined;
  for (const [key, draft] of entries) {
    const present = isDraft(draft);
    if ((next ?? draftKeys).has(key) === present) continue;
    next ??= new Set(draftKeys);
    if (present) next.add(key); else next.delete(key);
  }
  if (!next) return;
  draftKeys = next;
  for (const listener of listeners) listener();
}

function load() {
  if (loading) return;
  const changed = new Set<string>();
  subscribeAttachmentDrafts((key, draft) => { changed.add(key); apply([[key, draft]]); });
  // A draft written while the list loads is newer than the list.
  loading = listAttachmentDrafts().then(entries => apply(entries.filter(([key]) => !changed.has(key)))).catch(() => undefined);
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

/** Ids of the user's tasks that hold text or files not sent yet, on this device. */
export function useDraftTaskIds(userId: string): ReadonlySet<string> {
  useEffect(load, []);
  const keys = useSyncExternalStore(subscribe, () => draftKeys, () => draftKeys);
  return useMemo(() => {
    const prefix = `${userId}:`;
    return new Set(userId ? [...keys].filter(key => key.startsWith(prefix)).map(key => key.slice(prefix.length)) : []);
  }, [keys, userId]);
}

export const DraftTaskIdsContext = createContext<ReadonlySet<string>>(new Set());

export function TaskDraftMark({ taskId }: { taskId: string }) {
  const { t } = usePortalI18n();
  return useContext(DraftTaskIdsContext).has(taskId) ? <span className="task-draft-mark">{t("sessions.draft")}</span> : null;
}
