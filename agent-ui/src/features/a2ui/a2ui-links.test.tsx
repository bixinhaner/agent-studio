import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { A2uiBlock } from "./A2uiBlock";
import type { A2uiLinkProps } from "./a2ui-link-context";

if (typeof CSSStyleSheet !== "undefined" && !("replaceSync" in CSSStyleSheet.prototype)) {
  Object.defineProperty(CSSStyleSheet.prototype, "replaceSync", { value() {}, configurable: true });
}

afterEach(() => cleanup());

const CODE = `surface("l")
root = Card(col)
col = Column([Text("见 [手册](</usr/local/agent-studio/data/knowledge-sets/Docs/a/doc.md#L3>) 和 [ITU](https://www.itu.int/)"), KeyValue([{label: "来源", value: "**结论：**可以 · [规格](https://example.com/spec)"}])])`;

async function rendered(view: ReturnType<typeof render>) {
  await waitFor(() => expect(view.container.querySelectorAll("a, [data-link]").length).toBeGreaterThan(0), { timeout: 5000 });
  return view.container;
}

describe("links and emphasis in cards", () => {
  it("opens web links in a new tab and never links to raw file paths without a surface link", async () => {
    const root = await rendered(render(<A2uiBlock code={CODE} complete mode="readonly" />));
    const links = [...root.querySelectorAll("a")];
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["https://www.itu.int/", "https://example.com/spec"]);
    expect(links.every((a) => a.getAttribute("target") === "_blank")).toBe(true);
    expect(root.textContent).toContain("手册");
    expect(root.textContent).not.toContain("**");
    expect([...root.querySelectorAll("strong")].map((s) => s.textContent)).toContain("结论：");
  });

  it("draws every link with the surface's link component", async () => {
    const seen: string[] = [];
    function SurfaceLink({ href, children }: A2uiLinkProps) {
      seen.push(href ?? "");
      return <span data-link={href}>{children}</span>;
    }
    const root = await rendered(render(<A2uiBlock code={CODE} complete mode="readonly" renderLink={SurfaceLink} />));
    expect(root.querySelectorAll("[data-link]")).toHaveLength(3);
    expect(seen.some((href) => href.startsWith("/usr/local/agent-studio/data/knowledge-sets/Docs/a/doc.md"))).toBe(true);
  });
});
