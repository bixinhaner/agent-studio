import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Modal } from "antd";
import { Inbox, Folder, LoaderCircle, MessageSquare, Search, SquarePen } from "lucide-react";

import { usePortalI18n } from "../i18n";
import { type ThreadOut } from "../portal-api-types";
import { type PortalWorkspaceTask, type PortalWorkspaceTaskMatch } from "../workspace";
import { selectRailTasks } from "../workspace-rail-tasks";
import { WorkspaceSearchSnippet } from "./WorkspaceSearchSnippet";

const RECENT_LIMIT = 8;
const MATCH_LIMIT = 40;
const CONTENT_SEARCH_DELAY_MS = 250;

export type SearchDialogTask = { id: string; folder_id?: string | null };

type DialogItem = {
  key: string;
  icon: ReactNode;
  label: string;
  meta?: string;
  folderIsUnfiled?: boolean;
  when?: string;
  match?: PortalWorkspaceTaskMatch;
  group?: string;
  run(): void;
};

function formatWhen(value: string, locale: string, now = new Date()): string {
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return "";
  const sameDay = at.toDateString() === now.toDateString();
  return sameDay
    ? at.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })
    : at.toLocaleDateString(locale, { month: "short", day: "numeric", ...(at.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
}

/**
 * ⌘K task search, like ChatGPT's "Search chats": typing filters task titles at once and,
 * after a short pause, asks the server for tasks whose conversation text matches.
 * Arrow keys pick, Enter opens. Files and folders go to the full search page.
 */
export function WorkspaceSearchDialog(props: {
  open: boolean;
  threads: readonly ThreadOut[];
  unfiledFolderId?: string;
  folderName(folderId: string | null | undefined): string;
  readOnly?: boolean;
  onClose(): void;
  onOpenTask(task: SearchDialogTask): void;
  /** Server search over task titles and conversation text. */
  searchTasks?(query: string): Promise<PortalWorkspaceTask[]>;
  onNewTask(): void;
  onSearchWorkspace(query: string): void;
}) {
  const { t, intlLocale } = usePortalI18n();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const trimmed = query.trim();
  const [content, setContent] = useState<{ query: string; tasks: PortalWorkspaceTask[]; failed: boolean } | null>(null);
  const searchTasks = props.searchTasks;

  useEffect(() => {
    if (!props.open || !trimmed || !searchTasks) {
      setContent(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      searchTasks(trimmed).then(
        (tasks) => {
          if (!cancelled) setContent({ query: trimmed, tasks, failed: false });
        },
        () => {
          if (!cancelled) setContent({ query: trimmed, tasks: [], failed: true });
        }
      );
    }, CONTENT_SEARCH_DELAY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [props.open, searchTasks, trimmed]);

  const contentReady = content?.query === trimmed ? content : null;
  const contentLoading = Boolean(trimmed && searchTasks && !contentReady);

  useEffect(() => {
    if (!props.open) return;
    setQuery("");
    setActiveIndex(0);
  }, [props.open]);

  const tasks = useMemo(
    () => selectRailTasks(props.threads, { query: trimmed, untitledLabel: t("sessions.newConversation") })
      .slice(0, trimmed ? MATCH_LIMIT : RECENT_LIMIT),
    [props.threads, t, trimmed]
  );

  const items = useMemo<DialogItem[]>(() => {
    const close = (run: () => void) => () => {
      props.onClose();
      run();
    };
    const list: DialogItem[] = [];
    if (!trimmed && !props.readOnly) {
      list.push({ key: "new", icon: <SquarePen size={16} />, label: t("workspace.newTask"), run: close(props.onNewTask) });
    }
    const matchById = new Map((contentReady?.tasks || []).map((task) => [task.id, task.match]));
    const pushTask = (task: SearchDialogTask & { title?: string | null; updated_at?: string }, group: string, match?: PortalWorkspaceTaskMatch) => {
      const folderId = task.folder_id || props.unfiledFolderId || "";
      list.push({
        key: `task:${task.id}`,
        icon: <MessageSquare size={16} />,
        label: task.title?.trim() || t("sessions.newConversation"),
        meta: props.folderName(folderId),
        folderIsUnfiled: Boolean(props.unfiledFolderId) && folderId === props.unfiledFolderId,
        when: task.updated_at,
        match,
        group,
        run: close(() => props.onOpenTask({ id: task.id, folder_id: task.folder_id }))
      });
    };
    const titleGroup = trimmed ? t("workspace.tasks") : t("workspace.recentTasks");
    for (const thread of tasks) pushTask(thread, titleGroup, matchById.get(thread.id));
    if (contentReady) {
      const shown = new Set(tasks.map((thread) => thread.id));
      for (const task of contentReady.tasks) {
        if (!shown.has(task.id) && task.match) pushTask(task, t("workspace.searchDialogContentGroup"), task.match);
      }
    }
    if (trimmed) {
      list.push({
        key: "workspace",
        icon: <Search size={16} />,
        label: t("workspace.searchDialogInWorkspace", { query: trimmed }),
        group: t("workspace.searchDialogMoreGroup"),
        run: close(() => props.onSearchWorkspace(trimmed))
      });
    }
    return list;
  }, [contentReady, props, t, tasks, trimmed]);

  useEffect(() => {
    setActiveIndex(0);
  }, [trimmed]);

  useEffect(() => {
    const option = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    // jsdom has no scrollIntoView.
    if (typeof option?.scrollIntoView === "function") option.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) => Math.min(items.length - 1, index + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => Math.max(0, index - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      items[activeIndex]?.run();
    }
  };

  const listId = "workspace-search-dialog-list";
  const taskCount = items.filter((item) => item.key.startsWith("task:")).length;
  const statusText = contentLoading
    ? t("workspace.searchDialogSearchingContent")
    : contentReady?.failed
      ? t("workspace.searchDialogContentFailed")
      : trimmed && taskCount === 0
        ? t("workspace.searchDialogNoMatch")
        : "";

  return (
    <Modal
      open={props.open}
      onCancel={props.onClose}
      footer={null}
      closable={false}
      width={600}
      className="workspace-search-dialog"
      afterOpenChange={(open) => {
        if (open) inputRef.current?.focus();
      }}
      aria-label={t("workspace.searchDialogLabel")}
    >
      <div className="workspace-search-dialog-field">
        <Search size={18} aria-hidden="true" />
        <input
          ref={inputRef}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder={t("workspace.searchDialogPlaceholder")}
          aria-label={t("workspace.searchDialogLabel")}
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={items[activeIndex] ? `${listId}-${activeIndex}` : undefined}
          autoComplete="off"
          spellCheck={false}
        />
        <kbd className="workspace-rail-kbd">Esc</kbd>
      </div>
      <div className="workspace-search-dialog-list" id={listId} role="listbox" ref={listRef}>
        {items.map((item, index) => (
          <div key={item.key} style={{ display: "contents" }}>
            {item.key === "workspace" && statusText ? (
              <p className="workspace-search-dialog-empty" role="status">
                {contentLoading ? <LoaderCircle size={13} className="workspace-search-dialog-spin" aria-hidden="true" /> : null}
                {statusText}
              </p>
            ) : null}
            {item.group && item.group !== items[index - 1]?.group ? (
              <p className="workspace-search-dialog-group" role="presentation">{item.group}</p>
            ) : null}
            <div
              id={`${listId}-${index}`}
              data-index={index}
              role="option"
              aria-selected={index === activeIndex}
              className={index === activeIndex ? "workspace-search-dialog-item is-active" : "workspace-search-dialog-item"}
              onMouseMove={() => setActiveIndex(index)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={item.run}
            >
              <span className="workspace-search-dialog-icon" aria-hidden="true">{item.icon}</span>
              {item.match ? (
                <span className="workspace-search-dialog-text">
                  <span className="workspace-search-dialog-label">{item.label}</span>
                  <WorkspaceSearchSnippet match={item.match} query={trimmed} />
                </span>
              ) : (
                <span className="workspace-search-dialog-label">{item.label}</span>
              )}
              {item.meta ? (
                <span className="workspace-search-dialog-meta">
                  {item.folderIsUnfiled ? <Inbox size={12} aria-hidden="true" /> : <Folder size={12} aria-hidden="true" />}
                  <span className="workspace-search-dialog-meta-name">{item.meta}</span>
                </span>
              ) : null}
              {item.key.startsWith("task:") ? (
                <span className="workspace-search-dialog-when">{formatWhen(item.when || "", intlLocale)}</span>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
}
