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

const RICH = `surface("rich")
$/trend = [{label: "1月", 收入: 12, 成本: 8}, {label: "2月", 收入: 15, 成本: 9}, {label: "3月", 收入: 11, 成本: 10}]
root = Card(col)
col = Column([head, metrics, table, chart, pie, steps, kv, note, code, more])
head = Row([Text("### 季度概览"), Badge("已达标", "success")], "spaceBetween")
metrics = Row([m1, m2])
m1 = Metric("收入", "38 万元", "+12% 环比", "positive", trend=[30, 33, 31, 38], weight=1)
m2 = Metric("平均时延", "42 ms", "+5 ms", "negative", weight=1)
table = Table(["方案", "价格", "带宽"], [["Lite", "¥99", 100], ["**Pro**", "¥299", 1000]], "数据来源：报价单", "Pro")
chart = Chart("line", $/trend, "收入与成本", "万元")
pie = Chart("donut", [{label: "4G", 占比: 60}, {label: "5G", 占比: 40}], "制式分布", "%")
steps = Timeline([{title: "提交申请", status: "done", time: "10:00"}, {title: "审批", status: "current", detail: "预计 **1 天**"}, {title: "开通", status: "todo"}])
kv = KeyValue([{label: "频段", value: "B40"}, {label: "功率", value: "10 W"}], 2)
note = Callout("切换前请备份配置。", "warning", "注意")
code = CodeBlock("systemctl restart omc", "bash")
more = Collapsible("展开详情", Progress("完成度", 72, 100, "success"))`;

describe("agent-studio components", () => {
  it("compiles every portal component and rejects bad enum values", () => {
    expect(compileA2uiBlock(RICH, true).ok).toBe(true);
    expect(compileA2uiBlock('surface("s")\nroot = Badge("x", "purple")', true).ok).toBe(false);
    expect(compileA2uiBlock('surface("s")\nroot = Chart("radar", [])', true).ok).toBe(false);
  });

  it("renders tables, charts, metrics, timelines and the rest", async () => {
    const view = render(<A2uiBlock code={RICH} complete mode="readonly" />);
    await waitFor(() => expect(view.container.querySelector(".a2ui-x-table")).not.toBeNull(), { timeout: 5000 });
    const root = view.container;
    expect(root.querySelectorAll(".a2ui-x-table tbody tr")).toHaveLength(2);
    expect(root.querySelector('.a2ui-x-table tr[data-highlight] strong')?.textContent).toBe("Pro");
    expect(root.querySelector(".a2ui-x-table td[data-numeric]")?.textContent).toBe("100");
    expect(root.querySelectorAll(".a2ui-x-chart path.a2ui-x-line")).toHaveLength(2);
    expect(root.querySelectorAll(".a2ui-x-slice")).toHaveLength(2);
    expect(root.querySelector(".a2ui-x-metric-delta[data-tone='negative']")?.textContent).toContain("+5 ms");
    expect(root.querySelectorAll(".a2ui-x-spark")).toHaveLength(1);
    expect(root.querySelector("tr[data-highlight] .a2ui-x-pick")?.textContent).toBe("推荐");
    expect(root.querySelector(".a2ui-x-timeline-item[data-status='current']")?.textContent).toContain("1 天");
    expect(root.querySelector(".a2ui-x-kv[data-columns='2']")?.textContent).toContain("B40");
    expect(root.querySelector(".a2ui-x-callout[data-tone='warning']")?.textContent).toContain("备份");
    expect(root.querySelector(".a2ui-x-code code")?.textContent).toBe("systemctl restart omc");
    expect(root.querySelector(".a2ui-x-badge[data-tone='success']")?.textContent).toBe("已达标");
    expect(root.querySelector(".a2ui-x-progress")).toBeNull();
    await act(async () => {
      root.querySelector<HTMLElement>(".a2ui-x-collapsible summary")!.click();
    });
    await waitFor(() => expect(root.querySelector(".a2ui-x-progress-caption")?.textContent).toBe("72%"));
    expect(root.querySelector(".a2ui-block-error")).toBeNull();
  });

  it("shows a chart's numbers as a table on request", async () => {
    const view = render(<A2uiBlock code={RICH} complete mode="readonly" />);
    await waitFor(() => expect(view.container.querySelector(".a2ui-x-chart")).not.toBeNull(), { timeout: 5000 });
    const toggle = view.container.querySelector<HTMLButtonElement>(".a2ui-x-chart .a2ui-x-link-button")!;
    await act(async () => toggle.click());
    expect(view.container.querySelector(".a2ui-x-chart table")?.textContent).toContain("15 万元");
  });
});
