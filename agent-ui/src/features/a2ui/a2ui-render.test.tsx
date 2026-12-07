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

  it("rejects components outside the catalog", () => {
    for (const component of ['Marquee("x")', 'Iframe("https://example.com")']) {
      const result = compileA2uiBlock(`surface("s")\nroot = ${component}`, true);
      expect(result.ok).toBe(false);
    }
  });

  it("accepts the basic media components, Material icon names and openUrl", () => {
    for (const component of ['Icon("home")', 'Icon("radio-tower")', 'Image("https://example.com/a.png")', 'Video("https://example.com/a.mp4")', 'AudioPlayer("/a.mp3")', 'Button(Text("go"), "primary", openUrl("https://example.com"))']) {
      expect(compileA2uiBlock(`surface("s")\nroot = ${component}`, true), component).toMatchObject({ ok: true });
    }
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
    const view = render(<A2uiBlock code={'surface("s")\nroot = Marquee("首页公告")'} complete mode="readonly" showErrorDetail />);
    await waitFor(() => expect(view.container.textContent).toContain("交互卡片无法显示"), { timeout: 5000 });
    expect(view.container.querySelector(".a2ui-block-error-detail")?.textContent).toContain("Marquee");
  });

  it("shows the card's text instead of an error in the portal, and reports the failure", async () => {
    const onInteraction = vi.fn();
    const code = 'surface("broken")\nroot = Column([Marquee("**主备切换**需要维护窗口"), Badge("warning")])';
    const view = render(<A2uiBlock code={code} complete mode="interactive" onInteraction={onInteraction} />);
    await waitFor(() => expect(view.container.querySelector(".a2ui-block-fallback strong")?.textContent).toBe("主备切换"), { timeout: 5000 });
    expect(view.container.textContent).toContain("没能显示成卡片");
    expect(view.container.textContent).not.toContain("Marquee");
    expect(view.container.textContent).not.toContain("warning");
    expect(view.container.querySelector(".a2ui-block-source")).toBeNull();
    expect(onInteraction).toHaveBeenCalledWith(expect.objectContaining({ type: "render_failed", surface: "broken" }));
  });

  it("speaks the card's language in its own words: an English card gets English chrome", async () => {
    const code = 'surface("en")\nroot = Column([Marquee("Switch-over needs a maintenance window")])';
    const view = render(<A2uiBlock code={code} complete mode="interactive" />);
    await waitFor(() => expect(view.container.textContent).toContain("couldn't be shown as a card"), { timeout: 5000 });
    expect(view.container.textContent).toContain("Switch-over needs a maintenance window");
  });

  it("shows a placeholder while an incomplete block cannot compile yet", async () => {
    const view = render(<A2uiBlock code={'surface("s")\nroot = Card(Text("正在生成'} complete={false} mode="interactive" />);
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
    // No label from the model: the row is marked by an icon only, never a fixed word.
    expect(root.querySelector("tr[data-highlight] .a2ui-x-pick")?.textContent).toBe("");
    expect(root.querySelector("tr[data-highlight] .a2ui-x-pick")?.getAttribute("aria-label")).toBe("推荐");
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

  it("renders the semantic components and keeps their state local", async () => {
    const SEMANTIC = `surface("semantic")
root = Card(col)
col = Column([sum, cmp, chk, dx, hl, fig, calc])
sum = Summary("最多直连 **4 台**", "按前传口计算", "success", ["BaiBNN 2.7"])
cmp = Compare([{name: "A", specs: [{label: "速率", value: "1"}], pros: ["便宜"]}, {name: "B", specs: [{label: "速率", value: "2"}], cons: ["贵"]}], "B")
chk = Checklist([{title: "备份", critical: true}, {title: "通知客户"}], "切换前")
dx = Diagnosis([{cause: "地址错误", likelihood: "high", check: "查看 ACS", fix: "改地址"}, {cause: "端口被拦", likelihood: "low"}])
hl = Highlights([{icon: "wifi", title: "覆盖"}, {icon: "nope", title: "容量"}], 2)
fig = Figure("/usr/local/agent-studio/data/knowledge-sets/Docs/x.png", "面板")
calc = Calculator([{key: "p", label: "功率", value: 10, min: 0, max: 20, step: 1}, {key: "k", label: "系数", value: 2, options: [{label: "×2", value: 2}, {label: "×3", value: 3}]}], [{key: "y", label: "结果", formula: "p * k", unit: "W", precision: 0, primary: true}], "示例", "y = p × k", {input: "p", output: "y", points: 5})`;
    const resolveImage = vi.fn((src: string) => (src.endsWith("x.png") ? "/files/x.png" : null));
    const view = render(<A2uiBlock code={SEMANTIC} complete mode="readonly" resolveImage={resolveImage} />);
    await waitFor(() => expect(view.container.querySelector(".a2ui-x-calc")).not.toBeNull(), { timeout: 5000 });
    const root = view.container;
    expect(root.querySelector(".a2ui-x-summary[data-tone='success'] strong")?.textContent).toBe("4 台");
    expect(root.querySelector(".a2ui-x-compare-item[data-recommended] .a2ui-x-compare-ribbon")?.textContent).toBe("");
    expect(root.querySelector(".a2ui-x-compare-item[data-recommended] .a2ui-x-compare-ribbon")?.getAttribute("aria-label")).toBe("推荐");
    expect(root.querySelectorAll(".a2ui-x-compare-spec")).toHaveLength(2);
    expect(root.querySelector(".a2ui-x-checklist-count")?.textContent).toBe("0 / 2");
    await act(async () => root.querySelector<HTMLLabelElement>(".a2ui-x-checklist-items label")!.click());
    expect(root.querySelector(".a2ui-x-checklist-count")?.textContent).toBe("1 / 2");
    expect(root.querySelector(".a2ui-x-diagnosis-items li[data-open]")?.textContent).toContain("查看 ACS");
    expect(root.querySelectorAll(".a2ui-x-highlight svg")).toHaveLength(2);
    expect(root.querySelector<HTMLImageElement>(".a2ui-x-figure img")?.getAttribute("src")).toBe("/files/x.png");
    expect(root.querySelector(".a2ui-x-calc-output[data-primary] .a2ui-x-calc-output-value")?.textContent).toBe("20W");
    const slider = root.querySelector<HTMLInputElement>(".a2ui-x-calc-slider")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(slider, "15");
      slider.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(root.querySelector(".a2ui-x-calc-output[data-primary] .a2ui-x-calc-output-value")?.textContent).toBe("30W");
    await act(async () => root.querySelectorAll<HTMLButtonElement>(".a2ui-x-calc-options button")[1].click());
    expect(root.querySelector(".a2ui-x-calc-output[data-primary] .a2ui-x-calc-output-value")?.textContent).toBe("45W");
    expect(root.querySelectorAll(".a2ui-x-calc-sweep path.a2ui-x-line")).toHaveLength(1);
    expect(root.querySelector(".a2ui-block-error")).toBeNull();
  });

  it("shows a figure's caption only when no resolver is given", async () => {
    const view = render(<A2uiBlock code={'surface("f")\nroot = Card(Figure("/a/b.png", "面板"))'} complete mode="readonly" />);
    await waitFor(() => expect(view.container.querySelector(".a2ui-x-figure")).not.toBeNull(), { timeout: 5000 });
    expect(view.container.querySelector(".a2ui-x-figure img")).toBeNull();
    expect(view.container.querySelector(".a2ui-x-figure-missing")?.textContent).toContain("图片在对话中显示");
  });

  it("offers every icon the component schema lists", async () => {
    const { HIGHLIGHT_ICON_NAMES } = await import("./a2ui-portal-renderers");
    const { PORTAL_ICON_NAMES } = await import("./a2ui-portal-components");
    expect([...HIGHLIGHT_ICON_NAMES].sort()).toEqual([...PORTAL_ICON_NAMES].sort());
  });

  it("renders a double-escaped line break in Text as a real break", async () => {
    const view = render(<A2uiBlock code={'surface("t")\nroot = Card(Text("**第一段**\\\\n第二段"))'} complete mode="readonly" />);
    await waitFor(() => expect(view.container.querySelector(".a2ui-markdown")).not.toBeNull(), { timeout: 5000 });
    expect(view.container.textContent).not.toContain("\\n");
    expect(view.container.textContent).toContain("第二段");
  });
  it("renders every component of the catalog in one surface", async () => {
    const { A2UI_ALLOWED_COMPONENTS } = await import("./a2ui-catalog");
    const code = `surface("all")
$/f = {name: "", ok: true, pick: ["a"], level: 40, day: "2026-12-06T00:00:00Z"}
$/items = [{name: "甲"}, {name: "乙"}]
root = Column([sum, row, list, tabs, modal, media, form, Divider(), extra])
sum = Summary("**可以**", "说明", "success", ["v1"])
row = Row([Card(Metric("速率", "1.2 Gbps", "+5%", "positive"), weight=1), Card(Column([Badge("在线", "success"), Progress("负载", 40), Icon("home"), Icon("radio-tower", "brand", 24), Icon({svgPath: "M2 2h20v20H2z"})]), weight=1), Divider("vertical")])
list = List(_template($/items, item), "horizontal")
item = Card(Text(formatString("\${name} #\${@index()}")))
tabs = Tabs([{title: "表", child: "tb"}, {title: "图", child: "ch"}])
tb = Table(["a", "b"], [["1", 2], ["3", 4], ["5", 6]], "注")
ch = Chart("line", [{label: "1", v: 1}, {label: "2", v: 3}, {label: "3", v: 2}], "趋势", "%")
modal = Modal(Button(Text("详情"), "borderless", Event("open")), Column([KeyValue([{label: "k", value: "v"}]), CodeBlock("ls", "bash"), Callout("注意", "warning")]))
media = Column([Image("https://example.com/a.png", "图", "cover", "avatar"), Figure("/a/b.png", "图"), Video("https://youtu.be/abc"), Video("https://example.com/a.mp4"), AudioPlayer("https://example.com/a.mp3", "录音")])
form = Column([TextField("名称", $/f/name, checks=[?required("必填")]), CheckBox("确认", $/f/ok), ChoicePicker("选项", "multipleSelection", [{label: "A", value: "a"}, {label: "B", value: "b"}], $/f/pick, "chips"), Slider("档位", 0, 100, $/f/level), DateTimeInput($/f/day, true, false, label="日期"), Button(Text(formatCurrency(12.5, "CNY")), "primary", openUrl("https://example.com"))])
extra = Column([Timeline([{title: "一", status: "done"}]), Compare([{name: "A"}, {name: "B"}], "A"), Checklist([{title: "x"}]), Diagnosis([{cause: "c", likelihood: "high"}]), Highlights([{icon: "home", title: "a"}, {icon: "star", title: "b"}]), Calculator([{key: "x", label: "X", value: 2, min: 0, max: 4}], [{key: "y", label: "Y", formula: "x * 2", primary: true}], note="n"), Collapsible("更多", Text("隐藏")), Text(formatDate("2026-12-06T00:00:00Z", "yyyy-MM-dd")), Text(formatNumber(1234.5, 1, true)), Text(pluralize(2, one="item", other="items"))])`;
    const used = new Set([...code.matchAll(/\b([A-Z][A-Za-z]+)\(/g)].map((match) => match[1]));
    expect(A2UI_ALLOWED_COMPONENTS.filter((name) => !used.has(name))).toEqual([]);
    const compiled = compileA2uiBlock(code, true);
    expect(compiled).toMatchObject({ ok: true });
    const view = render(<A2uiBlock code={code} complete mode="readonly" resolveImage={(src, kind) => (kind === "image" ? `/files${src}` : null)} />);
    await waitFor(() => expect(view.container.querySelector(".a2ui-x-calc")).not.toBeNull(), { timeout: 5000 });
    const root = view.container;
    expect(root.querySelector(".a2ui-block-error")).toBeNull();
    expect(root.querySelectorAll(".a2ui-x-icon svg").length).toBeGreaterThanOrEqual(3);
    expect([...root.querySelectorAll(".a2ui-x-icon svg path")].some((path) => path.getAttribute("d") === "M2 2h20v20H2z")).toBe(true);
    expect(root.querySelector<HTMLImageElement>(".a2ui-x-image")?.getAttribute("src")).toBe("https://example.com/a.png");
    expect(root.querySelector<HTMLImageElement>(".a2ui-x-figure img")?.getAttribute("src")).toBe("/files/a/b.png");
    expect(root.querySelector<HTMLAnchorElement>(".a2ui-x-media-link")?.getAttribute("href")).toBe("https://youtu.be/abc");
    expect(root.querySelector("video")?.getAttribute("src")).toBe("https://example.com/a.mp4");
    expect(root.querySelector("audio")?.getAttribute("src")).toBe("https://example.com/a.mp3");
    expect(root.textContent).toContain("甲 #0");
    expect(root.textContent).toContain("乙 #1");
    expect(root.textContent).toContain("1,234.5");
    expect(root.textContent).toContain("2026-12-06");
    expect(root.textContent).toContain("items");
  });

  it("keeps a placeholder event (no context, no userMessage) inside the card", async () => {
    const onFollowUp = vi.fn();
    const view = render(<A2uiBlock code={'surface("p")\nroot = Button(Text("打开"), "primary", Event("click"))'} complete mode="interactive" onFollowUp={onFollowUp} />);
    await waitFor(() => expect(view.container.querySelector("button")).not.toBeNull(), { timeout: 5000 });
    await act(async () => view.container.querySelector("button")!.click());
    expect(onFollowUp).not.toHaveBeenCalled();
  });
});

describe("labels written by the model", () => {
  it("uses the model's own words for the pick, badges, statuses and diagnosis headings", async () => {
    const code = `surface("labels")
root = Column([t, cmp, steps, chk, dx])
t = Table(["Plan", "Price"], [["Lite", "$9"], ["Pro", "$29"]], _, "Pro", "Best value")
cmp = Compare([{name: "2T2R", badge: "Cheapest"}, {name: "4T4R"}], "4T4R", "Antennas", "Fits high traffic")
steps = Timeline([{title: "Upgrade", status: "current", statusLabel: "Running now"}])
chk = Checklist([{title: "Backup", critical: true, tag: "Required"}], "Before you start")
dx = Diagnosis([{cause: "Wrong ACS URL", likelihood: "high", likelihoodLabel: "Most likely", check: "Open the web UI", fix: "Correct it"}], "Not online", "Confirm", "Resolve")`;
    const view = render(<A2uiBlock code={code} complete mode="interactive" />);
    await waitFor(() => expect(view.container.querySelector(".a2ui-x-diagnosis")).not.toBeNull(), { timeout: 5000 });
    const root = view.container;
    expect(root.querySelector("tr[data-highlight] .a2ui-x-pick")?.textContent).toBe("Best value");
    expect(root.querySelector(".a2ui-x-compare-item[data-recommended] .a2ui-x-compare-ribbon")?.textContent).toBe("Fits high traffic");
    expect(root.querySelector(".a2ui-x-compare-item[data-badged]:not([data-recommended]) .a2ui-x-compare-ribbon")?.textContent).toBe("Cheapest");
    expect(root.querySelector(".a2ui-x-timeline-item[data-status='current'] .a2ui-x-badge")?.textContent).toBe("Running now");
    expect(root.querySelector(".a2ui-x-checklist-critical")?.textContent).toBe("Required");
    expect(root.querySelector(".a2ui-x-diagnosis-likelihood")?.textContent).toBe("Most likely");
    expect([...root.querySelectorAll(".a2ui-x-diagnosis-label")].map((node) => node.textContent)).toEqual(["Confirm", "Resolve"]);
    // English card, English chrome.
    expect(root.textContent).toContain("Copy table");
    expect(root.textContent).not.toMatch(/[\u4e00-\u9fff]/);
  });
});

describe("table tools and interaction tracking", () => {
  it("copies a table as tab-separated text and reports what the reader did", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const onInteraction = vi.fn();
    const code = `surface("tbl")
root = Column([t, more])
t = Table(["站点", "负载"], [["**雅加达**", 72], ["泗水", 91]])
more = Collapsible("更多", Text("细节"))`;
    const view = render(<A2uiBlock code={code} complete mode="interactive" onInteraction={onInteraction} />);
    await waitFor(() => expect(view.container.querySelector(".a2ui-x-table-tools")).not.toBeNull(), { timeout: 5000 });
    const copy = view.container.querySelector<HTMLButtonElement>("[data-lc-event='table_copy']")!;
    expect(copy.textContent).toBe("复制表格");
    await act(async () => copy.click());
    expect(writeText).toHaveBeenCalledWith("站点\t负载\n雅加达\t72\n泗水\t91");
    await waitFor(() => expect(copy.textContent).toBe("已复制"));
    await act(async () => view.container.querySelector<HTMLElement>(".a2ui-x-collapsible summary")!.click());
    expect(onInteraction.mock.calls.map(([event]) => event.type)).toEqual(["table_copy", "collapsible_open"]);
    expect(onInteraction).toHaveBeenCalledWith(expect.objectContaining({ surface: "tbl" }));
  });
});
