import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { compileA2uiBlock } from "./a2ui-compiler";
import { A2uiBlock, a2uiActionPrompt } from "./A2uiBlock";

// jsdom has constructable stylesheets but not replaceSync, which the A2UI basic
// catalog uses to install its default theme; browsers have both.
if (typeof CSSStyleSheet !== "undefined" && !("replaceSync" in CSSStyleSheet.prototype)) {
  Object.defineProperty(CSSStyleSheet.prototype, "replaceSync", { value() {}, configurable: true });
}

const CARD = `surface("plan-compare")
$/plans = [{name: "Lite", price: "¥99"}, {name: "Pro", price: "¥299"}]
root = Card(col)
col = Column([title, list, btn])
title = Text("### 套餐对比")
list = List(_template($/plans, item))
item = Row([Text($name), Text($price)], "spaceBetween")
btn = Button(Text("选择 Pro"), "primary", Event("choose", {plan: "Pro"}, userMessage="我选择 Pro 套餐"))`;

afterEach(() => cleanup());

describe("A2UI compile", () => {
  it("compiles an Express block into a v1.0 createSurface message", () => {
    const result = compileA2uiBlock(CARD, true);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const create = (result.messages[0] as { version: string; createSurface: { components: Array<{ component: string }> } });
    expect(create.version).toBe("1.0");
    expect(create.createSurface.components.map((component) => component.component)).toContain("Button");
  });

  it("rejects components outside the agent-studio catalog", () => {
    for (const component of ['Icon("home")', 'Image("https://example.com/a.png")', 'Video("https://example.com/a.mp4")']) {
      const result = compileA2uiBlock(`surface("s")\nroot = ${component}`, true);
      expect(result.ok).toBe(false);
    }
  });

  it("rejects openUrl", () => {
    const result = compileA2uiBlock(
      'surface("s")\nroot = Button(Text("go"), "primary", openUrl("https://example.com"))',
      true
    );
    expect(result.ok).toBe(false);
  });

  it("reports syntax errors without the SDK help suffix", () => {
    const result = compileA2uiBlock('surface("s")\nroot = Card(', true);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).not.toContain("Help:");
  });
});

describe("A2UI action prompts", () => {
  it("prefers the userMessage the model wrote", () => {
    expect(a2uiActionPrompt({ name: "choose", userMessage: " 我选择 Pro 套餐 ", context: { plan: "Pro" } })).toBe("我选择 Pro 套餐");
  });

  it("drops backslashes the model left before line breaks", () => {
    expect(a2uiActionPrompt({ name: "x", userMessage: "第一行\\\n频段：B40\\\n功率：10W", context: {} })).toBe("第一行\n频段：B40\n功率：10W");
  });

  it("falls back to the action name and its context", () => {
    expect(a2uiActionPrompt({ name: "submit", context: { site: "雅加达", count: 3, empty: "" } })).toBe("submit（site: 雅加达；count: 3）");
  });
});

describe("A2uiBlock", () => {
  it("renders the card and drafts the action's userMessage, never sending it", async () => {
    const onFollowUp = vi.fn();
    const view = render(<A2uiBlock code={CARD} complete mode="interactive" onFollowUp={onFollowUp} />);
    await waitFor(() => expect(view.container.querySelector(".a2ui-surface-host")).not.toBeNull(), { timeout: 5000 });
    await waitFor(() => expect(view.container.querySelector("button")).not.toBeNull(), { timeout: 5000 });
    await act(async () => {
      view.container.querySelector("button")!.click();
    });
    await waitFor(() => expect(onFollowUp).toHaveBeenCalledTimes(1));
    expect(onFollowUp.mock.calls[0][0].prompt).toBe("我选择 Pro 套餐");
  });

  it("shows a compact fallback with the source when the block does not compile", async () => {
    const view = render(<A2uiBlock code={'surface("s")\nroot = Icon("home")'} complete mode="readonly" showErrorDetail />);
    await waitFor(() => expect(view.container.textContent).toContain("交互卡片无法显示"), { timeout: 5000 });
    expect(view.container.querySelector(".a2ui-block-error-detail")?.textContent).toContain("Icon");
  });

  it("keeps the source and compiler error out of the portal fallback", async () => {
    const view = render(<A2uiBlock code={'surface("s")\nroot = Icon("home")'} complete mode="interactive" />);
    await waitFor(() => expect(view.container.textContent).toContain("交互卡片无法显示"), { timeout: 5000 });
    expect(view.container.textContent).not.toContain("Icon");
    expect(view.container.querySelector(".a2ui-block-source")).toBeNull();
  });

  it("shows a placeholder while an incomplete block cannot compile yet", async () => {
    const view = render(<A2uiBlock code={'surface("s")\nroot = Card('} complete={false} mode="interactive" />);
    await waitFor(() => expect(view.container.textContent).toContain("界面生成中"), { timeout: 5000 });
  });
});
