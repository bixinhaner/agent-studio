/**
 * How each component property that holds text is displayed: "markdown" when
 * inline Markdown (bold, links, `code`) is rendered, "plain" when the text is
 * printed as-is. Keys are `Component.prop`, `Component.prop[].field` for
 * items, and `Component(variant).prop` where a variant changes the rendering.
 *
 * A test renders every property of A2UI_TEXT_PROBE_SURFACE with a Markdown
 * marker and fails when this table disagrees with what the renderers do, so
 * the skill's notes and the validator's check (both read this table) cannot
 * drift from the UI.
 */
type Json = unknown;
export type A2uiComponentNode = Record<string, Json> & { id: string; component: string };

/** Properties that are never display text (ids, links, code, formulas, data keys). */
const NOT_TEXT = new Set(["id", "component", "url", "posterUrl", "src", "svgPath", "language", "formula", "key", "child", "children", "content", "trigger", "path", "call", "surfaceId", "catalogId", "input", "output"]);

/** `Component.prop`, `Component.prop[].field`; Text-like variants as `Component(variant).prop`. */
export function textPropertyKey(component: A2uiComponentNode, path: Array<string | number>): string {
  const variant = typeof component.variant === "string" ? `(${component.variant})` : "";
  return `${component.component}${variant}.${path.map((part) => (typeof part === "number" ? "[]" : part)).join(".").replace(/\.\[\]/g, "[]")}`;
}

/** Every string leaf of a component's properties that could be display text. */
export function textLeaves(component: A2uiComponentNode, ids: Set<string>): Array<{ path: Array<string | number>; value: string }> {
  const out: Array<{ path: Array<string | number>; value: string }> = [];
  const walk = (value: Json, path: Array<string | number>) => {
    const last = path[path.length - 1];
    if (typeof last === "string" && NOT_TEXT.has(last)) return;
    if (typeof value === "string") {
      if (!ids.has(value) && !/^(https?:|\/|data:)/.test(value)) out.push({ path, value });
      return;
    }
    if (Array.isArray(value)) value.forEach((item, index) => walk(item, [...path, index]));
    else if (value && typeof value === "object") {
      const record = value as Record<string, Json>;
      if ("path" in record || "call" in record) return;
      for (const [key, item] of Object.entries(record)) walk(item, [...path, key]);
    }
  };
  for (const [key, value] of Object.entries(component)) {
    if (key === "id" || key === "component" || key === "variant") continue;
    walk(value, [key]);
  }
  return out;
}


export type A2uiTextRendering = "markdown" | "plain" | "code";

/** `code` is shown verbatim on purpose (CodeBlock); it renders like plain but is never flagged. */
export const A2UI_TEXT_RENDERING: Record<string, A2uiTextRendering> = {
  "AudioPlayer.description": "markdown",
  "Badge.text": "plain",
  "Calculator.title": "plain",
  "Calculator.inputs[].label": "plain",
  "Calculator.inputs[].unit": "plain",
  "Calculator.inputs[].options[].label": "plain",
  "Calculator.outputs[].label": "plain",
  "Calculator.outputs[].unit": "plain",
  "Calculator.outputs[].hint": "markdown",
  "Calculator.note": "markdown",
  "Callout.title": "plain",
  "Callout.text": "markdown",
  "Chart.title": "plain",
  "Chart.data[].label": "plain",
  "CheckBox.label": "plain",
  "Checklist.title": "plain",
  "Checklist.items[].title": "markdown",
  "Checklist.items[].detail": "markdown",
  "ChoicePicker.label": "plain",
  "ChoicePicker.options[].label": "plain",
  "CodeBlock.title": "plain",
  "CodeBlock.code": "code",
  "Collapsible.title": "markdown",
  "Compare.title": "plain",
  "Compare.items[].name": "markdown",
  "Compare.items[].tag": "plain",
  "Compare.items[].summary": "markdown",
  "Compare.items[].specs[].label": "plain",
  "Compare.items[].specs[].value": "markdown",
  "Compare.items[].pros[]": "markdown",
  "Compare.items[].cons[]": "markdown",
  "DateTimeInput.label": "plain",
  "Diagnosis.title": "plain",
  "Diagnosis.items[].cause": "markdown",
  "Diagnosis.items[].check": "markdown",
  "Diagnosis.items[].fix": "markdown",
  "Figure.caption": "markdown",
  "Highlights.items[].title": "markdown",
  "Highlights.items[].detail": "markdown",
  "KeyValue.items[].label": "plain",
  "KeyValue.items[].value": "markdown",
  "Metric.label": "markdown",
  "Metric.value": "plain",
  "Metric.delta": "plain",
  "Metric.caption": "markdown",
  "Progress.label": "markdown",
  "Progress.caption": "plain",
  "Slider.label": "plain",
  "Summary.headline": "markdown",
  "Summary.detail": "markdown",
  "Summary.tags[]": "plain",
  "Table.columns[]": "plain",
  "Table.rows[][]": "markdown",
  "Table.caption": "markdown",
  "Tabs.tabs[].title": "plain",
  "Text.text": "markdown",
  "Text(caption).text": "plain",
  "TextField.label": "plain",
  "Timeline.items[].title": "markdown",
  "Timeline.items[].detail": "markdown",
  "Timeline.items[].time": "plain"
};

/** Table key for a probe or lint key: the variant-specific entry if there is one, else the plain component entry. */
export function textRenderingKey(key: string): string {
  if (key in A2UI_TEXT_RENDERING) return key;
  return key.replace(/^([A-Za-z]+)\([^)]*\)/, "$1");
}

export function textRenderingOf(key: string): A2uiTextRendering | undefined {
  return A2UI_TEXT_RENDERING[textRenderingKey(key)];
}

/**
 * One line per component for the skill: which text properties render inline
 * Markdown. Everything else shows text as-is.
 */
export function markdownPropertySummary(): string {
  const byComponent = new Map<string, string[]>();
  for (const [key, mode] of Object.entries(A2UI_TEXT_RENDERING)) {
    if (mode !== "markdown") continue;
    const match = /^([A-Za-z]+)(\([^)]*\))?\.(.*)$/.exec(key)!;
    const name = match[2] ? `${match[1]} ${match[2].slice(1, -1)}` : match[1];
    byComponent.set(name, [...(byComponent.get(name) ?? []), match[3]]);
  }
  return [...byComponent.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, props]) => `${name}: ${props.join(", ")}`).join("; ");
}

/**
 * One surface holding every component with every text property filled, laid
 * out flat so nothing is hidden behind a tab, modal or closed section.
 */
export const A2UI_TEXT_PROBE_SURFACE = `surface("probe")
$/f = {name: "", ok: true, pick: ["a"], level: 40, day: "2026-12-06T00:00:00Z"}
root = Column([t1, t2, sum, met, prog, bdg, call, code, kv, tbl, chart, tl, cmp, chk, dia, hl, calc, fig, img, aud, col, tabs, modal, tf, cb, cp, sl, dt, btn])
t1 = Text("body text")
t2 = Text("caption text", "caption")
sum = Summary("headline", "detail", "success", ["tag"])
met = Metric("label", "1.2 Gbps", "+5%", "positive", "caption")
prog = Progress("label", 40, 100, "brand", "caption")
bdg = Badge("badge", "success")
call = Callout("text", "warning", "title")
code = CodeBlock("ls -la", "bash", "title")
kv = KeyValue([{label: "label", value: "value"}])
tbl = Table(["column", "b"], [["cell", "2"], ["x", "3"]], "caption")
chart = Chart("bar", [{label: "a", v: 1}, {label: "b", v: 2}], "title", "unit")
tl = Timeline([{title: "title", detail: "detail", time: "time", status: "done"}])
cmp = Compare([{name: "A", tag: "tag", summary: "summary", specs: [{label: "label", value: "value"}], pros: ["pro"], cons: ["con"]}, {name: "B", summary: "s"}], "A", "title")
chk = Checklist([{title: "title", detail: "detail", critical: true}], "title")
dia = Diagnosis([{cause: "cause", likelihood: "high", check: "check", fix: "fix"}], "title")
hl = Highlights([{title: "title", detail: "detail", icon: "home"}, {title: "b"}])
calc = Calculator([{key: "x", label: "label", value: 2, unit: "unit", min: 0, max: 4}, {key: "m", label: "mode", value: 1, options: [{label: "option", value: 1}]}], [{key: "y", label: "label", formula: "x * m", unit: "unit", primary: true, hint: "hint"}], "title", "note")
fig = Figure("/a/b.png", "caption")
img = Image("https://example.com/a.png", "description")
aud = AudioPlayer("https://example.com/a.mp3", "description")
col = Collapsible("title", Text("inside"), true)
tabs = Tabs([{title: "tab", child: "tabbody"}])
tabbody = Text("tab body")
modal = Modal(Button(Text("open"), "borderless", Event("open")), Text("modal body"))
tf = TextField("label", $/f/name, "placeholder")
cb = CheckBox("label", $/f/ok)
cp = ChoicePicker("label", "multipleSelection", [{label: "option", value: "a"}], $/f/pick)
sl = Slider("label", 0, 100, $/f/level)
dt = DateTimeInput($/f/day, true, false, label="label")
btn = Button(Text("button"), "primary", Event("go", {}, userMessage="message"))`;
