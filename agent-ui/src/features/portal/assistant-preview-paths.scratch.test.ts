import { describe, expect, it } from "vitest";
import { resolveRuntimeScratchDeliverableHref, resolveThreadPreviewPathFromHref } from "./assistant-preview-paths";

describe("links to deliverables in the runtime scratch area", () => {
  it("opens the copy the server published under outputs/", () => {
    expect(
      resolveThreadPreviewPathFromHref("sandbox:/.agent-studio/tmp/check10/Telcel_Annex10_内部差异核对.docx", "t-1")
    ).toBe("outputs/Telcel_Annex10_内部差异核对.docx");
    expect(
      resolveThreadPreviewPathFromHref(
        "/var/lib/agent-studio/sessions/x/thread-t-1/.agent-studio/tmp/a/Report%20v2.pdf#page=3",
        "t-1"
      )
    ).toBe("outputs/Report v2.pdf#page=3");
  });

  it("leaves scratch files the server does not publish, and the runtime home, alone", () => {
    expect(resolveRuntimeScratchDeliverableHref("sandbox:/.agent-studio/tmp/work/run.py")).toBeNull();
    expect(resolveRuntimeScratchDeliverableHref(".agent-studio/tmp/home/.codex/visualizations/v.html")).toBeNull();
    expect(resolveRuntimeScratchDeliverableHref("outputs/report.docx")).toBeNull();
  });

  it("drops the sandbox: prefix from other workspace links", () => {
    expect(resolveThreadPreviewPathFromHref("sandbox:outputs/report.docx", "t-1")).toBe("outputs/report.docx");
  });
});
