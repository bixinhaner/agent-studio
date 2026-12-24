import { expect, it } from "vitest";
import { completeFolderTasks, type PortalWorkspaceTask } from "./workspace";

const task = (id: number): PortalWorkspaceTask => ({ id: `t${id}`, title: `t${id}`, status: "regular", folder_id: "f", file_count: 0, created_at: "", updated_at: new Date(1e12 - id * 1000).toISOString() });

it("adds the tasks the folder endpoint leaves out, without duplicates", () => {
  const all = Array.from({ length: 519 }, (_, index) => task(index));
  const merged = completeFolderTasks(all.slice(0, 500), 519, all);
  expect(merged.map((item) => item.id)).toEqual(all.map((item) => item.id));
  const complete = all.slice(0, 3);
  expect(completeFolderTasks(complete, 3, all)).toBe(complete);
});
