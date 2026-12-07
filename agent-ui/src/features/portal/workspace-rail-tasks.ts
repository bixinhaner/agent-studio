import { type ThreadOut } from "./portal-api-types";

type RailThread = Pick<ThreadOut, "id" | "external_id" | "status" | "title" | "folder_id" | "updated_at" | "created_at">;

function threadTime(thread: RailThread): number {
  const value = Date.parse(thread.updated_at || thread.created_at);
  return Number.isFinite(value) ? value : 0;
}

/**
 * Tasks for the rail and the search dialog: every regular task (or one folder's)
 * matching the query, newest first. Tasks without a folder belong to the unfiled folder.
 */
export function selectRailTasks<T extends RailThread>(
  threads: readonly T[],
  options: { folderId?: string; unfiledFolderId?: string; query?: string; untitledLabel: string }
): T[] {
  const folderId = options.folderId?.trim() || "";
  const unfiledFolderId = options.unfiledFolderId?.trim() || "";
  const query = options.query?.trim().toLowerCase() || "";
  return threads
    .filter((thread) => thread.status === "regular")
    .filter((thread) => !folderId || (thread.folder_id?.trim() || unfiledFolderId) === folderId)
    .filter((thread) => !query || (thread.title?.trim() || options.untitledLabel).toLowerCase().includes(query))
    .map((thread, index) => ({ thread, index, at: threadTime(thread) }))
    .sort((left, right) => right.at - left.at || left.index - right.index)
    .map(({ thread }) => thread);
}
