import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Modal } from "antd";
import { Inbox, Folder, MessageSquare, Search, SquarePen } from "lucide-react";

import { usePortalI18n } from "../i18n";
import { type ThreadOut } from "../portal-api-types";
import { selectRailTasks } from "../workspace-rail-tasks";

const RECENT_LIMIT = 8;
const MATCH_LIMIT = 40;

type DialogItem = {
  key: string;
  icon: ReactNode;
  label: string;
  meta?: string;
  folderIsUnfiled?: boolean;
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
 * ⌘K task search, like ChatGPT's "Search chats": type to filter task titles,
 * arrow keys to pick, Enter to open. Files and folders go to the full search page.
 */
export function WorkspaceSearchDialog(props: {
  open: boolean;
  threads: readonly ThreadOut[];
  unfiledFolderId?: string;
  folderName(folderId: string | null | undefined): string;
  readOnly?: boolean;
  onClose(): void;
  onOpenTask(thread: ThreadOut): void;
  onNewTask(): void;
  onSearchWorkspace(query: string): void;
}) {
  const { t, intlLocale } = usePortalI18n();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const trimmed = query.trim();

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
    for (const thread of tasks) {
      const folderId = thread.folder_id || props.unfiledFolderId || "";
      list.push({
        key: `task:${thread.id}`,
        icon: <MessageSquare size={16} />,
        label: thread.title?.trim() || t("sessions.newConversation"),
        meta: props.folderName(folderId),
        folderIsUnfiled: Boolean(props.unfiledFolderId) && folderId === props.unfiledFolderId,
        run: close(() => props.onOpenTask(thread))
      });
    }
    if (trimmed) {
      list.push({
        key: "workspace",
        icon: <Search size={16} />,
        label: t("workspace.searchDialogInWorkspace", { query: trimmed }),
        run: close(() => props.onSearchWorkspace(trimmed))
      });
    }
    return list;
  }, [props, t, tasks, trimmed]);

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
  const firstTaskIndex = !trimmed && !props.readOnly ? 1 : 0;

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
            {index === firstTaskIndex && tasks.length > 0 ? (
              <p className="workspace-search-dialog-group" role="presentation">
                {trimmed ? t("workspace.tasks") : t("workspace.recentTasks")}
              </p>
            ) : null}
            {item.key === "workspace" && tasks.length === 0 ? (
              <p className="workspace-search-dialog-empty" role="presentation">{t("workspace.searchDialogNoMatch")}</p>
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
              <span className="workspace-search-dialog-label">{item.label}</span>
              {item.meta ? (
                <span className="workspace-search-dialog-meta">
                  {item.folderIsUnfiled ? <Inbox size={12} aria-hidden="true" /> : <Folder size={12} aria-hidden="true" />}
                  {item.meta}
                </span>
              ) : null}
              {item.key.startsWith("task:") ? (
                <span className="workspace-search-dialog-when">
                  {formatWhen(tasks.find((thread) => `task:${thread.id}` === item.key)?.updated_at || "", intlLocale)}
                </span>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
}
