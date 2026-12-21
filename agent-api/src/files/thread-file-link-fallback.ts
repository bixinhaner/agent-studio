import fs from "node:fs/promises";
import path from "node:path";

/**
 * Answers link files as if the conversation workspace were mounted at `/mnt/data` or
 * at `/` (`sandbox:/mnt/data/report.docx`, `sandbox:/report.docx`), or after moving
 * them into a subfolder (`output/pdf/`, `workspace-files/`). These helpers turn such a
 * link back into the workspace file it means. Keep the path mapping in sync with
 * `sandboxHrefToWorkspacePath` in agent-ui.
 */
const SERVER_ABSOLUTE_PATH_PATTERN = /^\/(?:var|usr|home|opt|srv|root|etc|tmp)\//;
const SEARCH_SKIPPED_DIRS = new Set(["node_modules", "__pycache__"]);
const SEARCH_MAX_DEPTH = 4;
const SEARCH_VISIT_LIMIT = 2000;

export function normalizeThreadFileLinkPath(value: string | undefined): string | undefined {
  if (typeof value !== "string") return value;
  let target = value.trim();
  if (!target) return target;
  const hadSandboxPrefix = /^sandbox:/i.test(target);
  target = target.replace(/^(?:sandbox:|file:\/\/)/i, "").replace(/\\/g, "/").trim();
  target = target.replace(/^\/+mnt\/data(?:\/+|$)/i, "");
  if (hadSandboxPrefix && target.startsWith("/") && !SERVER_ABSOLUTE_PATH_PATTERN.test(target)) {
    target = target.replace(/^\/+/, "");
  }
  return target;
}

async function isFile(candidate: string): Promise<boolean> {
  const stat = await fs.stat(candidate).catch(() => null);
  return Boolean(stat?.isFile());
}

function isPathInside(parentDir: string, candidatePath: string): boolean {
  const relative = path.relative(path.resolve(parentDir), path.resolve(candidatePath));
  return relative === "" || Boolean(relative && !relative.startsWith("..") && !path.isAbsolute(relative));
}

/**
 * The workspace file a link most likely means when its own path does not exist: the
 * same name in `outputs/`, at the workspace root, then the shallowest match in a
 * visible subfolder (hidden folders such as `.agent-studio` and `.codex` are skipped).
 * Only ever returns a file inside the workspace.
 */
export async function findThreadLinkedFileByName(
  workspacePath: string,
  requestedPath: string | undefined
): Promise<string | undefined> {
  const normalized = normalizeThreadFileLinkPath(requestedPath);
  if (!normalized) return undefined;
  const baseName = path.posix.basename(normalized.replace(/[#?].*$/, ""));
  if (!baseName || baseName === "." || baseName === ".." || baseName.startsWith(".")) return undefined;

  const workspace = path.resolve(workspacePath);
  for (const candidate of [path.join(workspace, "outputs", baseName), path.join(workspace, baseName)]) {
    if (isPathInside(workspace, candidate) && (await isFile(candidate))) return candidate;
  }

  let level: string[] = [workspace];
  let visited = 0;
  for (let depth = 0; depth < SEARCH_MAX_DEPTH && level.length > 0; depth += 1) {
    const next: string[] = [];
    for (const dir of level) {
      const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        visited += 1;
        if (visited > SEARCH_VISIT_LIMIT) return undefined;
        if (entry.name.startsWith(".")) continue;
        const entryPath = path.join(dir, entry.name);
        if (entry.isFile() && entry.name === baseName && depth > 0) return entryPath;
        if (entry.isDirectory() && !SEARCH_SKIPPED_DIRS.has(entry.name)) next.push(entryPath);
      }
    }
    level = next.sort();
  }
  return undefined;
}

/**
 * Resolves a `path` the portal asked for: the path itself when it is a file inside the
 * workspace (checked by `resolve`, which throws for paths outside it), otherwise the
 * file the link most likely means. Keeps `resolve`'s error or candidate when nothing
 * matches, so callers still answer "outside the workspace" / "does not exist".
 */
export async function resolveLinkedThreadFileAbsolutePath(
  workspacePath: string,
  filePath: string | undefined,
  resolve: (filePath: string | undefined) => string
): Promise<string> {
  const normalized = normalizeThreadFileLinkPath(filePath);
  let candidate: string | undefined;
  let failure: unknown;
  try {
    candidate = resolve(normalized);
  } catch (error) {
    failure = error;
  }
  if (candidate && (await isFile(candidate))) return candidate;
  if (normalized) {
    const fallback = await findThreadLinkedFileByName(workspacePath, normalized);
    if (fallback) return fallback;
  }
  if (candidate) return candidate;
  throw failure;
}
