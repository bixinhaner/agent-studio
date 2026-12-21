import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  findThreadLinkedFileByName,
  normalizeThreadFileLinkPath,
  resolveLinkedThreadFileAbsolutePath
} from "./thread-file-link-fallback.js";

let workspace: string;

async function touch(relativePath: string): Promise<string> {
  const absolutePath = path.join(workspace, relativePath);
  await fs.mkdir(path.dirname(absolutePath), { recursive: true });
  await fs.writeFile(absolutePath, relativePath);
  return absolutePath;
}

function strictResolve(filePath: string | undefined): string {
  if (!filePath) throw new Error("Either relative_path or path is required");
  const candidate = path.isAbsolute(filePath) ? path.resolve(filePath) : path.resolve(workspace, filePath);
  if (!candidate.startsWith(`${workspace}${path.sep}`)) throw new Error("File path is outside the thread workspace");
  return candidate;
}

beforeEach(async () => {
  workspace = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "thread-link-")));
});

afterEach(async () => {
  await fs.rm(workspace, { recursive: true, force: true });
});

describe("normalizeThreadFileLinkPath", () => {
  it("maps sandbox mounts to workspace-relative paths and keeps server paths", () => {
    expect(normalizeThreadFileLinkPath("sandbox:/mnt/data/报价单.pdf")).toBe("报价单.pdf");
    expect(normalizeThreadFileLinkPath("/mnt/data/outputs/a.pptx")).toBe("outputs/a.pptx");
    expect(normalizeThreadFileLinkPath("sandbox:/合同更新版.docx")).toBe("合同更新版.docx");
    expect(normalizeThreadFileLinkPath("sandbox:outputs/a.docx")).toBe("outputs/a.docx");
    expect(normalizeThreadFileLinkPath("sandbox:/var/lib/agent-studio/x/a.docx")).toBe("/var/lib/agent-studio/x/a.docx");
    expect(normalizeThreadFileLinkPath("/var/lib/agent-studio/x/a.docx")).toBe("/var/lib/agent-studio/x/a.docx");
    expect(normalizeThreadFileLinkPath(undefined)).toBeUndefined();
  });
});

describe("resolveLinkedThreadFileAbsolutePath", () => {
  it("serves the requested file when it exists", async () => {
    const file = await touch("smooth/source.zip");
    await expect(resolveLinkedThreadFileAbsolutePath(workspace, "sandbox:/mnt/data/smooth/source.zip", strictResolve)).resolves.toBe(file);
  });

  it("finds a /mnt/data or root link that lives in outputs/ or at the root", async () => {
    const inOutputs = await touch("outputs/Telcel_Backhaul_Monitoring_EN.pptx");
    const atRoot = await touch("合同更新版.docx");
    await expect(
      resolveLinkedThreadFileAbsolutePath(workspace, "/mnt/data/Telcel_Backhaul_Monitoring_EN.pptx", strictResolve)
    ).resolves.toBe(inOutputs);
    // An older portal strips only `sandbox:` and sends an absolute path outside the workspace.
    await expect(resolveLinkedThreadFileAbsolutePath(workspace, "/合同更新版.docx", strictResolve)).resolves.toBe(atRoot);
  });

  it("finds the shallowest same-named file in a visible subfolder", async () => {
    const shallow = await touch("output/pdf/车规级CPE报价单.pdf");
    await touch("output/pdf/old/deeper/车规级CPE报价单.pdf");
    await touch(".agent-studio/tmp/车规级CPE报价单.pdf");
    await expect(resolveLinkedThreadFileAbsolutePath(workspace, "/mnt/data/车规级CPE报价单.pdf", strictResolve)).resolves.toBe(shallow);
  });

  it("never looks in hidden folders and keeps the original answer when nothing matches", async () => {
    await touch(".codex/skills/SKILL.md");
    await expect(findThreadLinkedFileByName(workspace, "/mnt/data/SKILL.md")).resolves.toBeUndefined();
    await expect(resolveLinkedThreadFileAbsolutePath(workspace, "/etc/passwd", strictResolve)).rejects.toThrow(
      "outside the thread workspace"
    );
    await expect(resolveLinkedThreadFileAbsolutePath(workspace, "missing.docx", strictResolve)).resolves.toBe(
      path.join(workspace, "missing.docx")
    );
    await expect(resolveLinkedThreadFileAbsolutePath(workspace, undefined, strictResolve)).rejects.toThrow("required");
  });
});
