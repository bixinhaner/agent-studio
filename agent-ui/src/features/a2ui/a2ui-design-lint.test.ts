import { describe, expect, it } from "vitest";
import { compileA2uiBlock } from "./a2ui-compiler";
import { lintA2uiSurface } from "./a2ui-design-lint";
import { A2UI_SKILL_EXAMPLES } from "./a2ui-skill";

function lint(code: string) {
  const compiled = compileA2uiBlock(code, true);
  if (!compiled.ok) throw new Error(compiled.error);
  const create = (compiled.messages[0] as unknown as { createSurface: { components: never[]; dataModel?: unknown } }).createSurface;
  return lintA2uiSurface(create.components, create.dataModel ?? {});
}

describe("A2UI design checks", () => {
  it("the skill's own patterns pass without errors or hints", () => {
    for (const example of A2UI_SKILL_EXAMPLES) {
      expect(lint(example.code), example.title).toEqual([]);
    }
  });

  it("flags the habitual skeleton, buried figures and thin tables", () => {
    const findings = lint(`surface("x")
root = Card(col)
col = Column([t, kv, tb, note])
t = Text("### 结论")
kv = KeyValue([{label: "功率", value: "43 dBm，增益 15 dBi，余量 20 dB"}])
tb = Table(["项", "值"], [["a", "1"]])
note = Callout("仅供参考。", "info")`);
    const text = findings.map((finding) => finding.message).join("\n");
    expect(findings.every((finding) => finding.level === "hint")).toBe(true);
    expect(text).toContain("ends with an info Callout");
    expect(text).toContain("lead with a Summary or a Row of Metric tiles");
    expect(text).toContain("reads better as KeyValue");
  });

  it("suggests Compare, Checklist and Calculator where they fit", () => {
    const text = lint(`surface("y")
$/f = {x: ""}
root = Card(col)
col = Column([tb, tl, field, go])
tb = Table(["方案", "速率", "成本"], [["A", "1", "低"], ["B", "2", "高"]])
tl = Timeline([{title: "检查 GPS"}, {title: "确认传输"}, {title: "核对版本"}])
field = TextField("距离", $/f/x)
go = Button(Text("计算"), "primary", Event("calc", {}, userMessage="帮我计算"))`).map((finding) => finding.message).join("\n");
    expect(text).toContain("Compare shows them side by side");
    expect(text).toContain("Checklist lets them");
    expect(text).toContain("a Calculator computes it live");
  });

  it("flags double-escaped line breaks", () => {
    const text = lint('surface("n")\nroot = Card(col)\ncol = Column([a, b])\na = Text("**标题**\\\\n正文")\nb = KeyValue([{label: "x", value: "1"}])').map((finding) => finding.message).join("\n");
    expect(text).toContain("a: a string contains a literal");
  });

  it("reports broken calculators and unshowable media as errors; web images are fine", () => {
    const findings = lint(`surface("z")
root = Card(col)
col = Column([c, img, web, bad, icon])
c = Calculator([{key: "x", label: "X", value: 1}], [{key: "y", label: "Y", formula: "x + nope", primary: true}], note="m")
img = Figure("https://example.com/a.png")
web = Image("https://example.com/b.png")
bad = Video("javascript:alert(1)")
icon = Icon("no-such-icon")`);
    const errors = findings.filter((finding) => finding.level === "error").map((finding) => finding.message).join("\n");
    expect(errors).toContain("未定义的变量 nope");
    expect(errors).toContain("Video bad");
    expect(errors).not.toContain("example.com");
    expect(findings.map((finding) => finding.message).join("\n")).toContain('unknown icon "no-such-icon"');
  });

  it("reports Markdown in any property the renderer prints as-is, using the rendering table", () => {
    const findings = lint(`surface("m")
$/rows = [{label: "**带宽**", value: "[规范](https://example.com/spec)"}]
root = Card(col)
col = Column([kv, src, ok, note, met])
kv = KeyValue($/rows)
src = Text("见 [规范](https://example.com/spec)", "caption")
ok = Text("见 [规范](https://example.com/spec)")
note = Text("数据截至上周", "caption")
met = Metric("速率", "**1.2 Gbps**")`);
    const errors = findings.filter((finding) => finding.level === "error").map((finding) => finding.message);
    expect(errors).toHaveLength(3);
    expect(errors.join("\n")).toContain("KeyValue kv: items[].label shows text as-is");
    expect(errors.join("\n")).toContain("Text src: text shows text as-is");
    expect(errors.join("\n")).toContain("Metric met: value shows text as-is");
  });

  it("recognises checks and options in Indonesian as well", () => {
    const text = lint(`surface("i")
root = Card(col)
col = Column([tl, tb])
tl = Timeline([{title: "Periksa GPS"}, {title: "Pastikan transmisi"}, {title: "Cek versi"}])
tb = Table(["Opsi", "Kecepatan", "Biaya"], [["A", "1", "rendah"], ["B", "2", "tinggi"]])`).map((finding) => finding.message).join("\n");
    expect(text).toContain("Checklist lets them");
    expect(text).toContain("Compare shows them side by side");
  });

  it("finds the info-Callout ending whatever wraps the column", () => {
    const text = lint(`surface("w")
root = Column([s, note])
s = Summary("可以")
note = Callout("仅供参考。", "info")`).map((finding) => finding.message).join("\n");
    expect(text).toContain("ends with an info Callout");
  });
});

describe("lint lexicon", () => {
  it("counts CJK characters double so length limits match across languages", async () => {
    const { displayWidth, numberWithUnitPattern } = await import("./a2ui-lint-lexicon");
    expect(displayWidth("abc")).toBe(3);
    expect(displayWidth("基站")).toBe(4);
    expect("负载 91%，带宽 20 MHz，biaya Rp 5.000".match(numberWithUnitPattern())).toEqual(["91%", "20 MHz", "Rp 5.000"]);
  });
});
