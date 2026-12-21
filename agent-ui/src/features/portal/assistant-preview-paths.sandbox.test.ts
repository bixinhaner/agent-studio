import { describe, expect, it } from "vitest";
import {
  assistantMarkdownUrlTransform,
  resolveAssistantMarkdownImagePreviewPath,
  resolveThreadPreviewPathFromHref,
  sandboxHrefToWorkspacePath
} from "./assistant-preview-paths";

describe("sandbox: links the model writes as if the workspace were mounted elsewhere", () => {
  it("survives markdown URL sanitising", () => {
    expect(assistantMarkdownUrlTransform("sandbox:/mnt/data/报价单.pdf", "href", {} as never)).toBe(
      "sandbox:/mnt/data/报价单.pdf"
    );
    expect(assistantMarkdownUrlTransform("javascript:alert(1)", "href", {} as never)).toBe("");
    expect(assistantMarkdownUrlTransform("https://example.com/a", "href", {} as never)).toBe("https://example.com/a");
  });

  it("maps /mnt/data and workspace-root links to workspace-relative paths", () => {
    expect(resolveThreadPreviewPathFromHref("sandbox:/mnt/data/通商报销审核.xlsx", "t-1")).toBe("通商报销审核.xlsx");
    expect(resolveThreadPreviewPathFromHref("sandbox:/mnt/data/outputs/Topology.pptx", "t-1")).toBe("outputs/Topology.pptx");
    expect(resolveThreadPreviewPathFromHref("sandbox:/mnt/data/smooth/source.zip", "t-1")).toBe("smooth/source.zip");
    expect(resolveThreadPreviewPathFromHref("sandbox:/合同更新版.docx", "t-1")).toBe("合同更新版.docx");
    expect(resolveThreadPreviewPathFromHref("sandbox:/GSM_20261208_152401.txt", "t-1")).toBe("GSM_20261208_152401.txt");
    expect(resolveThreadPreviewPathFromHref("sandbox:/mnt/data/%E6%8A%A5%E4%BB%B7.pdf#page=2", "t-1")).toBe("报价.pdf#page=2");
  });

  it("opens files of any extension, not only previewable ones", () => {
    expect(resolveThreadPreviewPathFromHref("sandbox:/mnt/data/通商报销审核及原始凭证.zip", "t-1")).toBe(
      "通商报销审核及原始凭证.zip"
    );
    expect(resolveThreadPreviewPathFromHref("sandbox:outputs/月异动记录表.bas", "t-1")).toBe("outputs/月异动记录表.bas");
  });

  it("keeps real server paths absolute", () => {
    expect(sandboxHrefToWorkspacePath("sandbox:/var/lib/agent-studio/sessions/u/thread-t-1/outputs/a.docx")).toBe(
      "/var/lib/agent-studio/sessions/u/thread-t-1/outputs/a.docx"
    );
    expect(
      resolveThreadPreviewPathFromHref("sandbox:/var/lib/agent-studio/sessions/u/thread-t-1/outputs/a.docx", "t-1")
    ).toBe("/var/lib/agent-studio/sessions/u/thread-t-1/outputs/a.docx");
  });

  it("still publishes runtime scratch deliverables under outputs/", () => {
    expect(resolveThreadPreviewPathFromHref("sandbox:/mnt/data/.agent-studio/tmp/x/Report.pdf", "t-1")).toBe("outputs/Report.pdf");
  });

  it("resolves sandbox: image sources", () => {
    expect(resolveAssistantMarkdownImagePreviewPath({ src: "sandbox:/mnt/data/site.png", messageText: "" })).toBe("site.png");
  });
});
