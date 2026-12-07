import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PortalI18nProvider } from "../i18n";
import { PORTAL_WORKSPACE_DATA_SOURCE, type PortalWorkspaceNode } from "../workspace";
import { WORKSPACE_RAIL_FOLDER_TASK_LIMIT, WorkspaceRail } from "./WorkspaceRail";

function folder(id: string, name: string, parentId: string | null = null): PortalWorkspaceNode {
  return {
    id,
    parent_id: parentId,
    kind: "folder",
    name,
    system_key: null,
    mime_type: null,
    size_bytes: null,
    checksum: null,
    state: "active",
    created_by_type: "user",
    source_thread_id: null,
    created_at: "2026-07-27T00:00:00.000Z",
    updated_at: "2026-07-27T00:00:00.000Z"
  };
}

const unfiled = { ...folder("history-1", "未整理的历史任务"), system_key: "history_unfiled" };
const taskCounts: Record<string, number> = { "root-1": 2, "history-1": 12 };

function baseProps() {
  const fetchNodes = vi.fn().mockResolvedValue([]);
  return {
    workspace: null,
    rootNodes: [unfiled, folder("root-1", "员工AI培训")],
    selectedFolderId: "",
    taskCountOf: (folderId: string) => taskCounts[folderId] ?? 0,
    renderFolderTasks: (folderId: string, limit: number) => (
      <>
        {Array.from({ length: Math.min(limit, taskCounts[folderId] ?? 0) }, (_, index) => (
          <button type="button" key={index}>{`${folderId} 任务 ${index + 1}`}</button>
        ))}
      </>
    ),
    dataSource: { ...PORTAL_WORKSPACE_DATA_SOURCE, fetchNodes },
    onSelectFolder: vi.fn(),
    onCreateFolder: vi.fn(),
    onNewTask: vi.fn(),
    onOpenSearch: vi.fn()
  };
}

beforeEach(() => {
  window.localStorage.setItem("agent-studio.portal.locale.v1", "zh-CN");
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("WorkspaceRail", () => {
  it("puts 新任务 (with a folder picker) and search in the header", async () => {
    const props = baseProps();
    render(<PortalI18nProvider><WorkspaceRail {...props} /></PortalI18nProvider>);

    fireEvent.click(screen.getByRole("button", { name: "新任务" }));
    expect(await screen.findByText("新建任务到")).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: /员工AI培训/ }));
    expect(props.onNewTask).toHaveBeenCalledWith("root-1");
    fireEvent.click(screen.getByRole("button", { name: "搜索" }));
    expect(props.onOpenSearch).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "新任务" }).closest(".workspace-rail-head")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "全部任务" })).toBeNull();
  });

  it("lists custom folders first and the unfiled folder last, under its new name", () => {
    render(<PortalI18nProvider><WorkspaceRail {...baseProps()} /></PortalI18nProvider>);

    const labels = Array.from(document.querySelectorAll(".workspace-rail-folder-row .workspace-rail-row-label"))
      .map((node) => node.textContent);
    expect(labels).toEqual(["员工AI培训", "未分类任务"]);
  });

  it("opens a folder to its tasks with the chevron, without navigating", async () => {
    const props = baseProps();
    render(<PortalI18nProvider><WorkspaceRail {...props} /></PortalI18nProvider>);

    expect(screen.queryByRole("button", { name: "root-1 任务 1" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "展开员工AI培训" }));
    expect(await screen.findByRole("button", { name: "root-1 任务 2" })).toBeTruthy();
    expect(props.onSelectFolder).not.toHaveBeenCalled();
    expect(props.dataSource.fetchNodes).toHaveBeenCalledWith("root-1");

    fireEvent.click(screen.getByRole("button", { name: "收起员工AI培训" }));
    expect(screen.queryByRole("button", { name: "root-1 任务 1" })).toBeNull();
  });

  it("opens the folder page and expands it when the name is clicked, and remembers it", () => {
    const props = baseProps();
    const { unmount } = render(<PortalI18nProvider><WorkspaceRail {...props} /></PortalI18nProvider>);

    fireEvent.click(screen.getByRole("button", { name: "未分类任务" }));
    expect(props.onSelectFolder).toHaveBeenCalledWith("history-1");
    expect(screen.getAllByRole("button", { name: /^history-1 任务/ })).toHaveLength(WORKSPACE_RAIL_FOLDER_TASK_LIMIT);
    fireEvent.click(screen.getByRole("button", { name: "显示更多（还有 4 个）" }));
    expect(screen.getAllByRole("button", { name: /^history-1 任务/ })).toHaveLength(12);
    expect(screen.queryByRole("button", { name: /显示更多/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "收起" }));
    expect(screen.getAllByRole("button", { name: /^history-1 任务/ })).toHaveLength(WORKSPACE_RAIL_FOLDER_TASK_LIMIT);
    unmount();

    render(<PortalI18nProvider><WorkspaceRail {...baseProps()} /></PortalI18nProvider>);
    expect(screen.getByRole("button", { name: "history-1 任务 1" })).toBeTruthy();
  });

  it("lists the current folder first in the 新任务 picker", async () => {
    const child = folder("child-1", "01 数据与表格", "root-1");
    render(
      <PortalI18nProvider>
        <WorkspaceRail {...baseProps()} selectedFolderPath={[folder("root-1", "员工AI培训"), child]} />
      </PortalI18nProvider>
    );
    fireEvent.click(screen.getByRole("button", { name: "新任务" }));
    const items = (await screen.findAllByRole("menuitem")).map((node) => node.textContent);
    expect(items).toEqual(["01 数据与表格当前", "员工AI培训", "未分类任务"]);
  });

  it("reveals the folder of the open task", () => {
    render(
      <PortalI18nProvider>
        <WorkspaceRail {...baseProps()} selectedFolderPath={[folder("root-1", "员工AI培训")]} taskOpen />
      </PortalI18nProvider>
    );
    expect(screen.getByRole("button", { name: "root-1 任务 1" })).toBeTruthy();
  });

  it("starts a task inside a folder from its hover action", () => {
    const props = baseProps();
    render(<PortalI18nProvider><WorkspaceRail {...props} /></PortalI18nProvider>);

    fireEvent.click(screen.getByRole("button", { name: "在「员工AI培训」中新建任务" }));
    expect(props.onNewTask).toHaveBeenCalledWith("root-1");
  });

  it("shows running and unread state on a closed folder with text, not only colour", () => {
    render(
      <PortalI18nProvider>
        <WorkspaceRail {...baseProps()} runningFolderIds={new Set(["root-1"])} unreadFolderIds={new Set(["root-1"])} />
      </PortalI18nProvider>
    );
    expect(screen.getByLabelText("运行中任务, 未读任务")).toBeTruthy();
  });

  it("keeps the scheduled-task section above the account footer", () => {
    render(
      <PortalI18nProvider>
        <WorkspaceRail {...baseProps()} bottomSection={<button type="button">定时任务</button>} footer={<span>李可</span>} />
      </PortalI18nProvider>
    );
    const bottom = screen.getByRole("button", { name: "定时任务" }).closest(".workspace-rail-bottom");
    expect(bottom?.nextElementSibling?.className).toBe("workspace-rail-footer");
  });

  it("keeps folder browsing but removes write actions in read-only mode", () => {
    render(
      <PortalI18nProvider>
        <WorkspaceRail {...baseProps()} readOnly title="培训案例" />
      </PortalI18nProvider>
    );

    expect(screen.getByText("培训案例")).toBeTruthy();
    expect(screen.getByRole("button", { name: "员工AI培训" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "搜索" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "新任务" })).toBeNull();
    expect(screen.queryByRole("button", { name: "新建文件夹" })).toBeNull();
    expect(screen.queryByRole("button", { name: "在「员工AI培训」中新建任务" })).toBeNull();
  });

  it("shows a More menu only for editable custom folders", () => {
    render(<PortalI18nProvider><WorkspaceRail {...baseProps()} /></PortalI18nProvider>);

    expect(screen.getByRole("button", { name: "“员工AI培训”的更多操作" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "“未整理的历史任务”的更多操作" })).toBeNull();
  });
});
