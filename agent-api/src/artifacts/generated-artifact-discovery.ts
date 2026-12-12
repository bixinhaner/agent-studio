import fs from "node:fs/promises";
import path from "node:path";

import type { RuntimeFileChange } from "./runtime-generated-artifacts.js";

const GENERATED_ARTIFACT_SCAN_DIRS = new Set([
  "output",
  "outputs",
  "artifacts",
  "downloads",
  "deliverables",
  "exports"
]);
const GENERATED_ARTIFACT_SCAN_LIMIT = 50;
const GENERATED_ARTIFACT_VISIT_LIMIT = 1000;
const PRIMARY_DELIVERABLE_EXTENSIONS = new Set([
  ".pdf",
  ".doc",
  ".docx",
  ".xls",
  ".xlsx",
  ".ppt",
  ".pptx",
  ".zip",
  ".md",
  ".markdown",
  ".csv",
  ".tsv",
  ".txt",
  ".html",
  ".htm",
  ".mp4",
  ".srt"
]);
const VISUAL_DELIVERABLE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp"]);

function trimOrUndefined(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

function normalizeRelativePath(value: string): string {
  return value.replace(/\\/g, "/").replace(/^\/+/, "").trim();
}

function isPathInside(parentDir: string, candidatePath: string): boolean {
  const relative = path.relative(path.resolve(parentDir), path.resolve(candidatePath));
  return relative === "" || Boolean(relative && !relative.startsWith("..") && !path.isAbsolute(relative));
}

function resolveWorkspaceFilePath(
  workspacePath: string,
  filePath: string
): { absolutePath: string; relativePath: string } {
  const workspace = path.resolve(workspacePath);
  const requestedPath = trimOrUndefined(filePath);
  if (!requestedPath) throw new Error("File path is required");
  const absolutePath = path.isAbsolute(requestedPath)
    ? path.resolve(requestedPath)
    : path.resolve(workspace, requestedPath);
  if (!isPathInside(workspace, absolutePath)) throw new Error("File path is outside the thread workspace");
  const relativePath = normalizeRelativePath(path.relative(workspace, absolutePath));
  if (!relativePath) throw new Error("File path is not a file inside the thread workspace");
  return { absolutePath, relativePath };
}

function decodeLocalArtifactReference(value: string): string | undefined {
  let normalized = value.trim().replace(/^<|>$/g, "").trim();
  if (!normalized || /^https?:\/\//i.test(normalized)) return undefined;
  normalized = normalized.replace(/^(?:sandbox:|file:\/\/)/i, "");
  normalized = normalized.replace(/["'`}>,.;:]+$/g, "").trim();
  if (!normalized) return undefined;
  try {
    return decodeURIComponent(normalized);
  } catch {
    return normalized;
  }
}

function mergeRuntimeFileChanges(groups: RuntimeFileChange[][]): RuntimeFileChange[] {
  const out: RuntimeFileChange[] = [];
  const seen = new Set<string>();
  for (const group of groups) {
    for (const change of group) {
      const normalizedPath = trimOrUndefined(change.path);
      if (!normalizedPath) continue;
      const key = path.resolve(normalizedPath);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        path: normalizedPath,
        kind: change.kind || "update",
        sourcePath: change.sourcePath,
        dataBase64: change.dataBase64,
        metadata: change.metadata
      });
    }
  }
  return out;
}

export function extractReferencedArtifactChanges(input: {
  text: string;
  workspacePath: string;
}): RuntimeFileChange[] {
  const normalizedText = trimOrUndefined(input.text);
  if (!normalizedText) return [];

  const out: RuntimeFileChange[] = [];
  const seen = new Set<string>();
  const pushPath = (value: string) => {
    const decoded = decodeLocalArtifactReference(value);
    if (!decoded) return;
    let resolved: { absolutePath: string; relativePath: string };
    try {
      resolved = resolveWorkspaceFilePath(input.workspacePath, decoded);
    } catch {
      return;
    }
    if (seen.has(resolved.relativePath)) return;
    seen.add(resolved.relativePath);
    out.push({ path: resolved.absolutePath, kind: "text_reference" });
  };

  for (const match of normalizedText.matchAll(/::codex-file-citation\{[^}\n]*\bpath=(?:"([^"]+)"|'([^']+)')[^}\n]*\}/g)) {
    pushPath(match[1] ?? match[2] ?? "");
  }
  for (const match of normalizedText.matchAll(/\]\(([^)\n]+)\)/g)) pushPath(match[1] ?? "");
  for (const match of normalizedText.matchAll(/<([^<>\n]+)>/g)) pushPath(match[1] ?? "");
  for (const match of normalizedText.matchAll(/\bsandbox:([^\s<>)\]"}]+)/gi)) pushPath(`sandbox:${match[1] ?? ""}`);
  for (const match of normalizedText.matchAll(/(?:^|[\s(["'])(\/[^\s<>)\]"}]+)/g)) pushPath(match[1] ?? "");
  return out;
}

/**
 * The runtime's scratch area. Users cannot open anything under it: hidden paths are
 * blocked by artifact policy and the directory is cleaned after a few idle days.
 * `home/` holds the runtime's own home (Codex state, inline visualizations).
 */
const RUNTIME_SCRATCH_PREFIX = ".agent-studio/tmp/";
const RUNTIME_SCRATCH_HOME_PREFIX = ".agent-studio/tmp/home/";
export const RUNTIME_SCRATCH_PUBLISH_DIR = "outputs";

/**
 * Where a deliverable the answer links from the runtime scratch area is published, or
 * undefined when the path is not such a deliverable. The target is fixed
 * (`outputs/<name>`) so the portal can resolve the original link to the same file.
 */
export function runtimeScratchDeliverableTarget(relativePath: string): string | undefined {
  const normalized = normalizeRelativePath(relativePath);
  if (!normalized.startsWith(RUNTIME_SCRATCH_PREFIX) || normalized.startsWith(RUNTIME_SCRATCH_HOME_PREFIX)) {
    return undefined;
  }
  const baseName = path.posix.basename(normalized);
  if (!baseName || baseName.startsWith(".")) return undefined;
  const extension = path.posix.extname(baseName).toLowerCase();
  if (!PRIMARY_DELIVERABLE_EXTENSIONS.has(extension) && !VISUAL_DELIVERABLE_EXTENSIONS.has(extension)) {
    return undefined;
  }
  return `${RUNTIME_SCRATCH_PUBLISH_DIR}/${baseName}`;
}

/**
 * Copies a deliverable the answer linked from the runtime scratch area to its
 * `outputs/` target so it can be registered, previewed and downloaded like any other
 * output. The scratch copy stays, so later turns that use it still work. A target with
 * different content is replaced; workspace versioning keeps its earlier version.
 */
export async function publishRuntimeScratchDeliverable(input: {
  workspacePath: string;
  relativePath: string;
}): Promise<{ absolutePath: string; relativePath: string } | undefined> {
  const targetRelativePath = runtimeScratchDeliverableTarget(input.relativePath);
  if (!targetRelativePath) return undefined;
  const workspace = path.resolve(input.workspacePath);
  const source = resolveWorkspaceFilePath(workspace, input.relativePath);
  const target = resolveWorkspaceFilePath(workspace, targetRelativePath);
  const sourceStat = await fs.stat(source.absolutePath).catch(() => null);
  if (!sourceStat?.isFile()) return undefined;
  const sourceBuffer = await fs.readFile(source.absolutePath);
  const targetBuffer = await fs.readFile(target.absolutePath).catch(() => undefined);
  if (!targetBuffer || !targetBuffer.equals(sourceBuffer)) {
    await fs.mkdir(path.dirname(target.absolutePath), { recursive: true });
    await fs.writeFile(target.absolutePath, sourceBuffer);
  }
  return target;
}

export async function collectGeneratedArtifactChanges(input: {
  workspacePath: string;
  changedAfter?: Date;
  allowedExtensions: string[];
}): Promise<RuntimeFileChange[]> {
  const workspace = path.resolve(input.workspacePath);
  const sinceMs = input.changedAfter?.getTime() ?? 0;
  const allowedExtensions = new Set(input.allowedExtensions);
  const allowAllExtensions = allowedExtensions.has("*");
  const candidates: Array<{ change: RuntimeFileChange; priority: number; modifiedAt: number }> = [];
  let visitedFiles = 0;

  const scanDir = async (dir: string) => {
    if (visitedFiles >= GENERATED_ARTIFACT_VISIT_LIMIT) return;
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (visitedFiles >= GENERATED_ARTIFACT_VISIT_LIMIT) break;
      if (entry.name.startsWith(".")) continue;
      const absolutePath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await scanDir(absolutePath);
        continue;
      }
      if (!entry.isFile()) continue;
      visitedFiles += 1;
      const relativePath = normalizeRelativePath(path.relative(workspace, absolutePath));
      const extension = path.extname(relativePath).trim().toLowerCase();
      if (!allowAllExtensions && !allowedExtensions.has(extension)) continue;
      const stat = await fs.stat(absolutePath).catch(() => null);
      if (!stat?.isFile()) continue;
      if (sinceMs > 0 && stat.mtimeMs + 2000 < sinceMs) continue;
      const baseName = path.basename(relativePath).toLowerCase();
      const looksLikeQaOutput =
        baseName.endsWith(".inspect.ndjson") ||
        /^(?:preview|page|slide|montage|contact[-_]?sheet)(?:[-_.]|\d)/.test(baseName);
      const extensionPriority = PRIMARY_DELIVERABLE_EXTENSIONS.has(extension)
        ? 0
        : VISUAL_DELIVERABLE_EXTENSIONS.has(extension)
          ? 1
          : 2;
      candidates.push({
        change: { path: absolutePath, kind: "workspace_scan" },
        priority: extensionPriority + (looksLikeQaOutput ? 2 : 0),
        modifiedAt: stat.mtimeMs
      });
    }
  };

  const topLevelEntries = await fs.readdir(workspace, { withFileTypes: true }).catch(() => []);
  for (const entry of topLevelEntries) {
    if (!entry.isDirectory() || !GENERATED_ARTIFACT_SCAN_DIRS.has(entry.name)) continue;
    await scanDir(path.join(workspace, entry.name));
  }
  return candidates
    .sort((left, right) =>
      left.priority - right.priority ||
      right.modifiedAt - left.modifiedAt ||
      left.change.path.localeCompare(right.change.path)
    )
    .slice(0, GENERATED_ARTIFACT_SCAN_LIMIT)
    .map((candidate) => candidate.change);
}

const SKILL_DRAFT_DIR = "skill-drafts";
const SKILL_MANIFEST_FILE = "SKILL.md";
const SKILL_DRAFT_DIR_LIMIT = 50;
const SKILL_DRAFT_FILE_VISIT_LIMIT = 500;

function isSkillManifestChange(change: RuntimeFileChange): boolean {
  const normalizedPath = trimOrUndefined(change.path)?.replace(/\\/g, "/");
  if (!normalizedPath) return false;
  const kind = (change.kind || "").trim().toLowerCase();
  if (kind === "delete" || kind === "deleted" || kind === "remove" || kind === "removed") return false;
  return path.posix.basename(normalizedPath) === SKILL_MANIFEST_FILE;
}

/**
 * Finds `skill-drafts/<name>/SKILL.md` whose Skill folder changed during this turn.
 * Skills are often written by scripts (no runtime file-change event) or only have
 * their references edited, so the folder is checked as a whole. The SKILL.md path is
 * what the portal needs to offer the Install skill action.
 */
export async function collectSkillDraftChanges(input: {
  workspacePath: string;
  changedAfter?: Date;
}): Promise<RuntimeFileChange[]> {
  const draftRoot = path.join(path.resolve(input.workspacePath), SKILL_DRAFT_DIR);
  // Without a turn start time every old draft would look new, so nothing is scanned.
  const sinceMs = input.changedAfter?.getTime() ?? 0;
  if (sinceMs <= 0) return [];
  const entries = await fs.readdir(draftRoot, { withFileTypes: true }).catch(() => []);
  const out: RuntimeFileChange[] = [];
  for (const entry of entries.slice(0, SKILL_DRAFT_DIR_LIMIT)) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const skillDir = path.join(draftRoot, entry.name);
    const manifestPath = path.join(skillDir, SKILL_MANIFEST_FILE);
    const manifestStat = await fs.stat(manifestPath).catch(() => null);
    if (!manifestStat?.isFile()) continue;
    if (!(await directoryChangedSince(skillDir, sinceMs))) continue;
    out.push({ path: manifestPath, kind: "skill_draft" });
  }
  return out;
}

async function directoryChangedSince(dir: string, sinceMs: number): Promise<boolean> {
  let visited = 0;
  const visit = async (current: string): Promise<boolean> => {
    const entries = await fs.readdir(current, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (visited >= SKILL_DRAFT_FILE_VISIT_LIMIT) return false;
      const absolutePath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (await visit(absolutePath)) return true;
        continue;
      }
      if (!entry.isFile()) continue;
      visited += 1;
      const stat = await fs.stat(absolutePath).catch(() => null);
      if (stat && stat.mtimeMs + 2000 >= sinceMs) return true;
    }
    return false;
  };
  return await visit(dir);
}

export function selectGeneratedArtifactChanges(input: {
  publishedChanges?: RuntimeFileChange[];
  referencedChanges: RuntimeFileChange[];
  runtimeChanges: RuntimeFileChange[];
  scannedChanges: RuntimeFileChange[];
  skillDraftChanges?: RuntimeFileChange[];
}): RuntimeFileChange[] {
  // Skill manifests always stay with the reply, even when the answer links a zip or
  // publishes other files: without them the saved message loses its Install skill action.
  const skillChanges = [
    ...input.runtimeChanges.filter(isSkillManifestChange),
    ...(input.skillDraftChanges ?? [])
  ];
  if ((input.publishedChanges?.length ?? 0) > 0) {
    return mergeRuntimeFileChanges([input.publishedChanges!, skillChanges]);
  }
  if (input.referencedChanges.length > 0) {
    return mergeRuntimeFileChanges([input.referencedChanges, skillChanges]);
  }
  return mergeRuntimeFileChanges([input.runtimeChanges, input.scannedChanges, skillChanges]);
}
