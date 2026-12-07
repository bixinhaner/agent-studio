import { describe, expect, it } from "vitest";
import { buildAssistantContentFileUrl, resolveAssistantMarkdownImagePreviewPath } from "./assistant-preview-paths";

describe("Markdown image paths", () => {
  it("resolves a bare file name to the conversation workspace", () => {
    const messageText = "请扫码：\n\n![OA 钉钉登录二维码](OA钉钉扫码-1202-回款公示单.png)";
    const previewPath = resolveAssistantMarkdownImagePreviewPath({ src: "OA钉钉扫码-1202-回款公示单.png", messageText });
    expect(previewPath).toBe("OA钉钉扫码-1202-回款公示单.png");
    expect(buildAssistantContentFileUrl(previewPath!, "t-1")).toContain("/api/threads/t-1/files/content?path=OA");
  });

  it("still resolves images relative to the knowledge-base document they came from", () => {
    const doc = "/usr/local/agent-studio/data/knowledge-sets/Docs/Manual/doc.md";
    const messageText = `[手册](<${doc}>)\n\n![面板](media/panel.png)`;
    expect(resolveAssistantMarkdownImagePreviewPath({ src: "media/panel.png", messageText })).toBe(
      "/usr/local/agent-studio/data/knowledge-sets/Docs/Manual/media/panel.png"
    );
  });
});
