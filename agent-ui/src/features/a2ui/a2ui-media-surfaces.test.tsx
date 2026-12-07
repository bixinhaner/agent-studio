import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ConversationAuditMarkdown } from "../admin/ConversationAuditView";
import { PublicShareMarkdown } from "../public-share/PublicSharePage";

if (typeof CSSStyleSheet !== "undefined" && !("replaceSync" in CSSStyleSheet.prototype)) {
  Object.defineProperty(CSSStyleSheet.prototype, "replaceSync", { value() {}, configurable: true });
}

afterEach(() => cleanup());

const DOCS_IMAGE = "/usr/local/agent-studio/data/knowledge-sets/Docs/neutrino/panel.png";
const card = (src: string) => `<a2ui>\nsurface("f")\nroot = Card(Figure("${src}", "面板"))\n</a2ui>`;

async function figureImage(container: HTMLElement) {
  await waitFor(() => expect(container.querySelector(".a2ui-x-figure")).not.toBeNull(), { timeout: 5000 });
  return container.querySelector<HTMLImageElement>(".a2ui-x-figure img");
}

describe("card media outside the portal", () => {
  it("admin conversation record loads knowledge-base images in cards", async () => {
    const view = render(<ConversationAuditMarkdown text={card(DOCS_IMAGE)} threadId="t-1" />);
    const img = await figureImage(view.container);
    expect(img?.getAttribute("src")).toContain(encodeURIComponent(DOCS_IMAGE));
  });

  it("admin conversation record loads conversation files in cards", async () => {
    const view = render(<ConversationAuditMarkdown text={card("outputs/chart.png")} threadId="t-1" />);
    const img = await figureImage(view.container);
    expect(img?.getAttribute("src")).toMatch(/^\/api\/admin\/conversations\/t-1\/files\/content\?/);
  });

  it("public share loads knowledge-base images in cards through the share token", async () => {
    const view = render(<PublicShareMarkdown text={card(DOCS_IMAGE)} token="tok" />);
    const img = await figureImage(view.container);
    expect(img?.getAttribute("src")).toBe(`/public-api/thread-shares/tok/files/content?${new URLSearchParams({ path: DOCS_IMAGE })}`);
  });

  it("public share does not load other local files", async () => {
    const view = render(<PublicShareMarkdown text={card("/etc/passwd.png")} token="tok" />);
    expect(await figureImage(view.container)).toBeNull();
  });
});
