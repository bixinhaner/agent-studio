import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PortalI18nProvider } from "../i18n";
import { type ThreadOut } from "../portal-api-types";
import { WorkspaceSearchDialog } from "./WorkspaceSearchDialog";

function thread(id: string, title: string, updatedAt: string, folderId: string | null = null): ThreadOut {
  return {
    id,
    status: "regular",
    title,
    model: "gpt",
    reasoning_effort: "medium",
    folder_id: folderId,
    created_at: updatedAt,
    updated_at: updatedAt
  } as ThreadOut;
}

const threads = [
  thread("a", "基站回传用光纤还是微波", "2026-12-07T02:00:00.000Z", "f-enb"),
  thread("b", "巴厘岛旅行", "2026-12-06T02:00:00.000Z"),
  thread("c", "基站开站流程", "2026-12-05T02:00:00.000Z")
];

function renderDialog(overrides: Partial<Parameters<typeof WorkspaceSearchDialog>[0]> = {}) {
  const props = {
    open: true,
    threads,
    unfiledFolderId: "f-unfiled",
    folderName: (id: string | null | undefined) => (id === "f-enb" ? "enb" : "未分类任务"),
    onClose: vi.fn(),
    onOpenTask: vi.fn(),
    onNewTask: vi.fn(),
    onSearchWorkspace: vi.fn(),
    ...overrides
  };
  render(<PortalI18nProvider><WorkspaceSearchDialog {...props} /></PortalI18nProvider>);
  return props;
}

beforeEach(() => {
  window.localStorage.setItem("agent-studio.portal.locale.v1", "zh-CN");
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("WorkspaceSearchDialog", () => {
  it("starts with 新任务 and recent tasks with their folders", () => {
    renderDialog();
    const options = screen.getAllByRole("option").map((node) => node.textContent);
    expect(options[0]).toBe("新任务");
    expect(options[1]).toContain("基站回传用光纤还是微波");
    expect(options[1]).toContain("enb");
    expect(options[2]).toContain("未分类任务");
  });

  it("filters titles, moves with the arrow keys and opens with Enter", () => {
    const props = renderDialog();
    const input = screen.getByRole("combobox", { name: "搜索任务" });
    fireEvent.change(input, { target: { value: "基站" } });

    expect(screen.getAllByRole("option").map((node) => node.textContent?.slice(0, 6))).toEqual([
      "基站回传用光",
      "基站开站流程",
      "在文件、文件"
    ]);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(props.onOpenTask).toHaveBeenCalledWith(threads[2]);
    expect(props.onClose).toHaveBeenCalled();
  });

  it("hands file and folder search to the full search page", () => {
    const props = renderDialog();
    fireEvent.change(screen.getByRole("combobox", { name: "搜索任务" }), { target: { value: "报价单" } });
    expect(screen.getByText("没有标题匹配的任务。")).toBeTruthy();
    fireEvent.click(screen.getByRole("option", { name: /报价单/ }));
    expect(props.onSearchWorkspace).toHaveBeenCalledWith("报价单");
  });
});
