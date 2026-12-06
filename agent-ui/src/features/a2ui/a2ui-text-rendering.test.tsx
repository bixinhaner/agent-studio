import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { A2uiBlock } from "./A2uiBlock";
import { A2UI_ALLOWED_COMPONENTS } from "./a2ui-catalog";
import { buildTextProbe, readTextProbe } from "./a2ui-text-probe";
import { A2UI_TEXT_PROBE_SURFACE, A2UI_TEXT_RENDERING, markdownPropertySummary, textRenderingKey } from "./a2ui-text-rendering";

// jsdom has constructable stylesheets but not replaceSync, which the A2UI basic
// catalog uses to install its default theme; browsers have both.
if (typeof CSSStyleSheet !== "undefined" && !("replaceSync" in CSSStyleSheet.prototype)) {
  Object.defineProperty(CSSStyleSheet.prototype, "replaceSync", { value() {}, configurable: true });
}

afterEach(() => cleanup());

describe("text rendering table", () => {
  it("the probe surface holds every component of the catalog", () => {
    const used = new Set([...A2UI_TEXT_PROBE_SURFACE.matchAll(/\b([A-Z][A-Za-z]+)\(/g)].map((match) => match[1]));
    const layoutOnly = new Set(["Row", "List", "Card", "Divider", "Icon", "Video"]);
    expect(A2UI_ALLOWED_COMPONENTS.filter((name) => !used.has(name) && !layoutOnly.has(name))).toEqual([]);
  });

  it("matches what the renderers do for every text property", async () => {
    const { code, probes } = buildTextProbe(A2UI_TEXT_PROBE_SURFACE);
    const view = render(<A2uiBlock code={code} complete mode="readonly" resolveImage={(src) => `/files${src}`} />);
    await waitFor(() => expect(view.container.querySelector(".a2ui-x-calc")).not.toBeNull(), { timeout: 8000 });
    await act(async () => {
      view.container.querySelectorAll<HTMLElement>("details:not([open]) > summary").forEach((summary) => summary.click());
    });
    const seen = readTextProbe(view.container, probes);

    const mismatches: string[] = [];
    const observedKeys = new Set<string>();
    for (const [key, shown] of seen) {
      if (shown === "hidden") continue;
      const tableKey = textRenderingKey(key);
      observedKeys.add(tableKey);
      const declared = A2UI_TEXT_RENDERING[tableKey];
      const expected = declared === "code" ? "plain" : declared;
      if (expected !== shown) mismatches.push(`${tableKey}: declared ${declared ?? "nothing"}, renders ${shown}`);
    }
    for (const key of Object.keys(A2UI_TEXT_RENDERING)) {
      if (!observedKeys.has(key)) mismatches.push(`${key}: declared but not shown by the probe surface`);
    }
    expect(mismatches).toEqual([]);
  }, 30000);

  it("summarises the Markdown properties for the skill", () => {
    const summary = markdownPropertySummary();
    expect(summary).toContain("Text: text");
    expect(summary).toContain("KeyValue: items[].value");
    expect(summary).not.toContain("caption: text");
    expect(summary).not.toContain("Badge");
  });
});
