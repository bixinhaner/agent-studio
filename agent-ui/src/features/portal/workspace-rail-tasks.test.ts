import { describe, expect, it } from "vitest";

import { selectRailTasks } from "./workspace-rail-tasks";

function thread(id: string, updatedAt: string, extra: Partial<{ title: string; folder_id: string | null; status: "regular" | "archived" }> = {}) {
  return {
    id,
    external_id: `ext-${id}`,
    status: extra.status ?? ("regular" as const),
    title: extra.title ?? `任务 ${id}`,
    folder_id: extra.folder_id === undefined ? "folder-a" : extra.folder_id,
    created_at: updatedAt,
    updated_at: updatedAt
  };
}

describe("selectRailTasks", () => {
  const threads = [
    thread("old", "2026-11-01T02:00:00.000Z"),
    thread("new", "2026-12-07T02:00:00.000Z", { folder_id: "folder-b" }),
    thread("unfiled", "2026-12-06T02:00:00.000Z", { folder_id: null, title: "基站回传选型" }),
    thread("gone", "2026-12-07T03:00:00.000Z", { status: "archived" })
  ];

  it("lists every regular task newest first", () => {
    expect(selectRailTasks(threads, { untitledLabel: "新对话" }).map((item) => item.id)).toEqual(["new", "unfiled", "old"]);
  });

  it("filters to one folder, counting folderless tasks as unfiled", () => {
    expect(selectRailTasks(threads, { folderId: "unfiled-folder", unfiledFolderId: "unfiled-folder", untitledLabel: "新对话" })
      .map((item) => item.id)).toEqual(["unfiled"]);
    expect(selectRailTasks(threads, { folderId: "folder-a", untitledLabel: "新对话" }).map((item) => item.id)).toEqual(["old"]);
  });

  it("matches the search against titles", () => {
    expect(selectRailTasks(threads, { query: " 回传 ", untitledLabel: "新对话" }).map((item) => item.id)).toEqual(["unfiled"]);
  });
});
