import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode
} from "react";
import { Button, Dropdown, Tooltip } from "antd";
import {
  ChevronDown,
  ChevronRight,
  Ellipsis,
  Folder,
  FolderOpen,
  FolderPlus,
  Inbox,
  Plus,
  Search,
  SquarePen,
  Trash2
} from "lucide-react";

import { usePortalI18n } from "../i18n";
import {
  PORTAL_WORKSPACE_DATA_SOURCE,
  type PortalWorkspaceDataSource,
  type PortalWorkspaceNode,
  type PortalWorkspaceSummary
} from "../workspace";
import { WorkspaceFolderMoreMenu } from "./WorkspaceFolderMoreMenu";

export const RECENT_WORKSPACE_VIEW = "__recent__";
export const AGENT_OUTPUTS_WORKSPACE_VIEW = "__agent_outputs__";
export const TRASH_WORKSPACE_VIEW = "__trash__";
/** Tasks listed under an open folder at first; "显示更多" adds a page at a time. */
export const WORKSPACE_RAIL_FOLDER_TASK_LIMIT = 8;
export const WORKSPACE_RAIL_FOLDER_TASK_PAGE = 20;
const EXPANDED_FOLDERS_STORAGE_KEY = "agent-studio.portal.workspace-rail.expanded.v1";

function readExpandedFolders(): Set<string> {
  try {
    const value = JSON.parse(window.localStorage.getItem(EXPANDED_FOLDERS_STORAGE_KEY) || "[]");
    return new Set(Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
  } catch {
    return new Set();
  }
}

function writeExpandedFolders(ids: Set<string>): void {
  try {
    window.localStorage.setItem(EXPANDED_FOLDERS_STORAGE_KEY, JSON.stringify([...ids]));
  } catch {
    // Storage may be unavailable (private mode); expansion still works for this visit.
  }
}

export function isMacPlatform(): boolean {
  return typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
}

/**
 * The portal's left rail: one folder tree, each folder opening to its tasks
 * (newest first), so every task is found where it is filed.
 */
export function WorkspaceRail(props: {
  workspace: PortalWorkspaceSummary | null;
  rootNodes: PortalWorkspaceNode[];
  /** Folders from the root to the open folder (or the open task's folder). */
  selectedFolderPath?: PortalWorkspaceNode[];
  /** Folder whose page is open; empty while a task or another page is open. */
  selectedFolderId: string;
  /** A task is open, so its row is highlighted. */
  taskOpen?: boolean;
  runningFolderIds?: ReadonlySet<string>;
  unreadFolderIds?: ReadonlySet<string>;
  loading?: boolean;
  errorText?: string;
  /** How many tasks are filed directly in a folder. */
  taskCountOf(folderId: string): number;
  /** Renders a folder's newest tasks (at most `limit`). */
  renderFolderTasks(folderId: string, limit: number): ReactNode;
  /** Rows pinned above the account footer (e.g. scheduled tasks). */
  bottomSection?: ReactNode;
  footer?: ReactNode;
  refreshKey?: number;
  onSelectFolder(folderId: string): void;
  onCreateFolder(): void;
  onNewTask(folderId?: string): void;
  onOpenSearch(): void;
  onFolderChanged?(action: "rename" | "move" | "trash", folder: PortalWorkspaceNode): void;
  dataSource?: PortalWorkspaceDataSource;
  readOnly?: boolean;
  title?: string;
}) {
  const { t } = usePortalI18n();
  const folders = useMemo(() => {
    const all = props.rootNodes.filter((node) => node.kind === "folder");
    // 未分类任务 is where new tasks land, so it closes the list like an inbox.
    return [...all.filter((node) => !node.system_key), ...all.filter((node) => node.system_key)];
  }, [props.rootNodes]);
  const [expandedFolderIds, setExpandedFolderIds] = useState<Set<string>>(readExpandedFolders);
  const [childrenByFolderId, setChildrenByFolderId] = useState<Record<string, PortalWorkspaceNode[]>>({});
  const [loadingFolderIds, setLoadingFolderIds] = useState<Set<string>>(new Set());
  const [taskLimitByFolderId, setTaskLimitByFolderId] = useState<Record<string, number>>({});
  const searchShortcut = isMacPlatform() ? "⌘K" : "Ctrl K";

  const loadChildren = useCallback(async (folder: PortalWorkspaceNode) => {
    // The unfiled folder only holds tasks.
    if (folder.system_key) {
      setChildrenByFolderId((current) => ({ ...current, [folder.id]: [] }));
      return;
    }
    setLoadingFolderIds((current) => new Set(current).add(folder.id));
    try {
      const children = await (props.dataSource ?? PORTAL_WORKSPACE_DATA_SOURCE).fetchNodes(folder.id);
      setChildrenByFolderId((current) => ({ ...current, [folder.id]: children }));
    } catch {
      setChildrenByFolderId((current) => ({ ...current, [folder.id]: [] }));
    } finally {
      setLoadingFolderIds((current) => {
        const next = new Set(current);
        next.delete(folder.id);
        return next;
      });
    }
  }, [props.dataSource]);

  useEffect(() => {
    setChildrenByFolderId({});
  }, [props.refreshKey]);

  // Expanded folders need their sub-folders loaded (also after a refresh).
  const allKnownFolders = useMemo(() => {
    const byId = new Map<string, PortalWorkspaceNode>();
    for (const folder of folders) byId.set(folder.id, folder);
    for (const children of Object.values(childrenByFolderId)) {
      for (const child of children) if (child.kind === "folder") byId.set(child.id, child);
    }
    for (const folder of props.selectedFolderPath || []) byId.set(folder.id, folder);
    return byId;
  }, [childrenByFolderId, folders, props.selectedFolderPath]);

  useEffect(() => {
    for (const folderId of expandedFolderIds) {
      const folder = allKnownFolders.get(folderId);
      if (folder && childrenByFolderId[folderId] === undefined && !loadingFolderIds.has(folderId)) {
        void loadChildren(folder);
      }
    }
  }, [allKnownFolders, childrenByFolderId, expandedFolderIds, loadChildren, loadingFolderIds]);

  // Opening a folder or a task reveals it in the tree, once per change of place.
  const selectedPathKey = (props.selectedFolderPath || []).map((folder) => folder.id).join("/");
  const revealedPathKeyRef = useRef("");
  useEffect(() => {
    if (!selectedPathKey || revealedPathKeyRef.current === selectedPathKey) return;
    revealedPathKeyRef.current = selectedPathKey;
    setExpandedFolderIds((current) => {
      const ids = selectedPathKey.split("/");
      if (ids.every((id) => current.has(id))) return current;
      const next = new Set(current);
      ids.forEach((id) => next.add(id));
      writeExpandedFolders(next);
      return next;
    });
  }, [selectedPathKey]);

  const toggleFolder = useCallback((folderId: string) => {
    setExpandedFolderIds((current) => {
      const next = new Set(current);
      next.has(folderId) ? next.delete(folderId) : next.add(folderId);
      writeExpandedFolders(next);
      return next;
    });
  }, []);

  const renderFolder = (folder: PortalWorkspaceNode, depth: number): ReactNode => {
    const selected = props.selectedFolderId === folder.id;
    const expanded = expandedFolderIds.has(folder.id);
    const loading = loadingFolderIds.has(folder.id);
    const childFolders = (childrenByFolderId[folder.id] || []).filter((node) => node.kind === "folder");
    const unfiled = folder.system_key === "history_unfiled";
    const FolderIcon = unfiled ? Inbox : expanded ? FolderOpen : Folder;
    const folderName = unfiled ? t("workspace.historyTasks") : folder.name;
    const taskCount = props.taskCountOf(folder.id);
    const taskLimit = taskLimitByFolderId[folder.id] ?? WORKSPACE_RAIL_FOLDER_TASK_LIMIT;
    const hiddenTaskCount = Math.max(0, taskCount - taskLimit);
    // An open folder shows each task's own state, so the folder repeats it only when closed.
    const hasRunningTasks = !expanded && (props.runningFolderIds?.has(folder.id) ?? false);
    const hasUnreadTasks = !expanded && (props.unreadFolderIds?.has(folder.id) ?? false);
    const folderStateLabel = [
      hasRunningTasks ? t("workspace.runningTasks") : "",
      hasUnreadTasks ? t("workspace.unreadTasks") : ""
    ].filter(Boolean).join(", ");
    const style = { "--rail-depth": depth } as CSSProperties;
    const empty = !loading && childFolders.length === 0 && taskCount === 0;

    return (
      <div key={folder.id} className="workspace-rail-folder" data-system-folder={folder.system_key || undefined}>
        <div
          className={selected ? "workspace-rail-row workspace-rail-folder-row is-active" : "workspace-rail-row workspace-rail-folder-row"}
          style={style}
        >
          <button
            type="button"
            className="workspace-rail-folder-toggle"
            aria-label={t(expanded ? "workspace.collapseFolder" : "workspace.expandFolder", { name: folderName })}
            aria-expanded={expanded}
            onClick={() => toggleFolder(folder.id)}
          >
            {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
          <button
            type="button"
            className="workspace-rail-row-main"
            aria-current={selected ? "page" : undefined}
            onClick={() => {
              if (!expanded) toggleFolder(folder.id);
              props.onSelectFolder(folder.id);
            }}
          >
            <span className="workspace-rail-row-icon" aria-hidden="true"><FolderIcon size={16} /></span>
            <span className="workspace-rail-row-label" title={folderName}>{folderName}</span>
            {folderStateLabel ? (
              <span className="workspace-rail-row-status" aria-label={folderStateLabel} title={folderStateLabel}>
                {hasRunningTasks ? <span className="thread-running-indicator" aria-hidden="true" /> : null}
                {hasUnreadTasks ? <span className="workspace-rail-unread-dot" aria-hidden="true" /> : null}
              </span>
            ) : null}
          </button>
          {!props.readOnly ? (
            <span className="workspace-rail-row-actions">
              <button
                type="button"
                className="workspace-rail-icon-btn"
                aria-label={t("workspace.newTaskInFolder", { name: folderName })}
                title={t("workspace.newTaskInFolder", { name: folderName })}
                onClick={() => props.onNewTask(folder.id)}
              >
                <Plus size={15} />
              </button>
              {!folder.system_key ? (
                <WorkspaceFolderMoreMenu
                  folder={folder}
                  onChanged={(action, updatedFolder) => {
                    setChildrenByFolderId({});
                    props.onFolderChanged?.(action, updatedFolder);
                  }}
                />
              ) : null}
            </span>
          ) : null}
        </div>
        {expanded ? (
          <div className="workspace-rail-folder-children">
            {childFolders.map((child) => renderFolder(child, depth + 1))}
            {taskCount > 0 ? (
              <div className="workspace-task-list" style={{ "--rail-depth": depth + 1 } as CSSProperties}>
                {props.renderFolderTasks(folder.id, taskLimit)}
              </div>
            ) : null}
            {hiddenTaskCount > 0 || taskLimit > WORKSPACE_RAIL_FOLDER_TASK_LIMIT ? (
              <div className="workspace-rail-more-tasks-row" style={{ "--rail-depth": depth + 1 } as CSSProperties}>
                {hiddenTaskCount > 0 ? (
                  <button
                    type="button"
                    className="workspace-rail-more-tasks"
                    onClick={() => setTaskLimitByFolderId((current) => ({
                      ...current,
                      [folder.id]: taskLimit + WORKSPACE_RAIL_FOLDER_TASK_PAGE
                    }))}
                  >
                    {t("workspace.showMoreTasks", { count: hiddenTaskCount })}
                  </button>
                ) : null}
                {hiddenTaskCount > WORKSPACE_RAIL_FOLDER_TASK_PAGE ? (
                  <button
                    type="button"
                    className="workspace-rail-more-tasks"
                    onClick={() => setTaskLimitByFolderId((current) => ({ ...current, [folder.id]: taskCount }))}
                  >
                    {t("workspace.showAllTasks")}
                  </button>
                ) : null}
                {taskLimit > WORKSPACE_RAIL_FOLDER_TASK_LIMIT ? (
                  <button
                    type="button"
                    className="workspace-rail-more-tasks"
                    onClick={() => setTaskLimitByFolderId((current) => {
                      const next = { ...current };
                      delete next[folder.id];
                      return next;
                    })}
                  >
                    {t("workspace.showFewerTasks")}
                  </button>
                ) : null}
              </div>
            ) : null}
            {loading ? (
              <span className="workspace-rail-hint" style={{ "--rail-depth": depth + 1 } as CSSProperties}>{t("common.loading")}</span>
            ) : empty ? (
              <span className="workspace-rail-hint" style={{ "--rail-depth": depth + 1 } as CSSProperties}>{t("workspace.folderEmptyShort")}</span>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  };

  // 新任务 asks where the task goes: the folder you are in first, then every top-level folder.
  const currentFolder = (props.selectedFolderPath || []).slice(-1)[0] ?? null;
  const newTaskTargets = [
    ...(currentFolder ? [currentFolder] : []),
    ...folders.filter((folder) => folder.id !== currentFolder?.id)
  ];
  const newTaskMenuItems = [
    { key: "__title", type: "group" as const, label: t("workspace.newTaskPickFolder"), children: newTaskTargets.map((folder) => {
      const unfiled = folder.system_key === "history_unfiled";
      const isCurrent = folder.id === currentFolder?.id;
      return {
        key: folder.id,
        icon: unfiled ? <Inbox size={15} /> : <Folder size={15} />,
        label: unfiled ? t("workspace.historyTasks") : folder.name,
        extra: isCurrent ? t("workspace.currentFolder") : undefined,
        className: isCurrent ? "is-current" : undefined
      };
    }) }
  ];

  return (
    <aside
      className="workspace-rail"
      data-tour="workspace"
      data-task-open={props.taskOpen ? "true" : undefined}
      aria-label={t("workspace.title")}
    >
      <div className="workspace-rail-head">
        <h2>{props.title || t("workspace.mine")}</h2>
        <div className="workspace-rail-head-actions">
          {!props.readOnly ? (
            <Dropdown
              trigger={["click"]}
              placement="bottomRight"
              overlayClassName="workspace-rail-new-task-menu"
              menu={{
                items: newTaskMenuItems,
                selectable: false,
                onClick: ({ key }) => props.onNewTask(key)
              }}
            >
              <button type="button" className="workspace-rail-new-task" aria-haspopup="menu">
                <SquarePen size={15} aria-hidden="true" />
                <span>{t("workspace.newTask")}</span>
                <ChevronDown size={13} aria-hidden="true" />
              </button>
            </Dropdown>
          ) : null}
          <Tooltip title={`${t("workspace.searchTasks")} ${searchShortcut}`} placement="bottom">
            <Button
              type="text"
              size="small"
              className="workspace-rail-more"
              icon={<Search size={16} />}
              aria-label={t("workspace.searchTasks")}
              aria-keyshortcuts={isMacPlatform() ? "Meta+K" : "Control+K"}
              onClick={props.onOpenSearch}
            />
          </Tooltip>
          {!props.readOnly ? (
            <Dropdown
              trigger={["click"]}
              placement="bottomRight"
              menu={{
                items: [
                  { key: "folder", icon: <FolderPlus size={15} />, label: t("workspace.newFolder") },
                  { type: "divider" },
                  { key: "trash", icon: <Trash2 size={15} />, label: t("workspace.trash") }
                ],
                selectable: false,
                onClick: ({ key }) => {
                  if (key === "folder") props.onCreateFolder();
                  else props.onSelectFolder(TRASH_WORKSPACE_VIEW);
                }
              }}
            >
              <Button
                type="text"
                size="small"
                className={props.selectedFolderId === TRASH_WORKSPACE_VIEW ? "workspace-rail-more is-active" : "workspace-rail-more"}
                icon={<Ellipsis size={16} />}
                aria-label={t("workspace.more")}
                aria-haspopup="menu"
              />
            </Dropdown>
          ) : null}
        </div>
      </div>

      <nav className="workspace-rail-scroll" aria-label={t("workspace.folders")}>
        <div className="workspace-rail-section-head">
          <span className="workspace-rail-section-title">{t("workspace.folders")}</span>
          {!props.readOnly ? (
            <button
              type="button"
              className="workspace-rail-icon-btn"
              aria-label={t("workspace.newFolder")}
              title={t("workspace.newFolder")}
              onClick={props.onCreateFolder}
            >
              <Plus size={14} />
            </button>
          ) : null}
        </div>
        <div className="workspace-rail-section-body">
          {folders.map((folder) => renderFolder(folder, 0))}
          {!props.readOnly && !props.loading && folders.length === 0 ? (
            <button type="button" className="workspace-rail-row workspace-rail-row-main is-muted" onClick={props.onCreateFolder}>
              <span className="workspace-rail-row-icon" aria-hidden="true"><FolderPlus size={16} /></span>
              <span className="workspace-rail-row-label">{t("workspace.createFirstFolder")}</span>
            </button>
          ) : null}
          {props.errorText ? <p className="workspace-rail-error">{props.errorText}</p> : null}
        </div>
      </nav>

      {props.selectedFolderId === TRASH_WORKSPACE_VIEW ? (
        <div className="workspace-rail-bottom">
          <button type="button" className="workspace-rail-row workspace-rail-row-main is-active" onClick={() => props.onSelectFolder(TRASH_WORKSPACE_VIEW)}>
            <span className="workspace-rail-row-icon" aria-hidden="true"><Trash2 size={16} /></span>
            <span className="workspace-rail-row-label">{t("workspace.trash")}</span>
          </button>
        </div>
      ) : null}

      {props.bottomSection ? <div className="workspace-rail-bottom">{props.bottomSection}</div> : null}

      {props.footer ? <div className="workspace-rail-footer">{props.footer}</div> : null}
    </aside>
  );
}
