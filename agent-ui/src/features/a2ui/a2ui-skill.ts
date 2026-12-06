import { SkillGenerator } from "@a2ui/agent";
import { a2uiCompileCatalog, createA2uiExpressFormat } from "./a2ui-catalog";
import { markdownPropertySummary } from "./a2ui-text-rendering";

/**
 * Pattern fragments in the skill. Each is a small, complete card that shows
 * one content shape; the skill tells the model to combine them, not copy one.
 * A test compiles every pattern, so the skill never teaches rejected syntax.
 */
export const A2UI_SKILL_EXAMPLES: { title: string; lead: string; code: string }[] = [
  {
    title: "A verdict and the numbers behind it",
    lead: "「NL0402 能接几个 RRU，功耗多少」— the answer is a result plus a few figures: Summary, then Metric tiles.",
    code: `surface("bbu-capacity")
root = Card(col)
col = Column([verdict, kpis, notes])
verdict = Summary("最多直连 **4 台** RRU", "每个 10GE 前传口直连 1 台；经 rHUB 扩展时按版本另算。", "success", ["BaiBNN 2.7"])
kpis = Row([m1, m2, m3])
m1 = Metric("前传光口", "4 个", caption="10GE SFP+", weight=1)
m2 = Metric("5G 单模功耗", "< 100 W", caption="规格上限", weight=1)
m3 = Metric("双模功耗", "< 150 W", caption="规格上限", weight=1)
notes = KeyValue([{label: "未给出", value: "典型功耗"}, {label: "扩展方式", value: "rHUB 级联"}], 2)`
  },
  {
    title: "Choosing between options",
    lead: "「室分选 2T2R 还是 4T4R」— 2–4 options: Compare side by side, the pick highlighted, pros and cons per option.",
    code: `surface("ant-choice")
root = Card(col)
col = Column([pick, options])
pick = Summary("高话务场景选 **4T4R**", "上行受限的站点收益主要在下行。", "brand")
options = Compare([{name: "2T2R", tag: "覆盖优先", specs: [{label: "下行峰值", value: "≈ 600 Mbps"}, {label: "单站成本", value: "基准"}], pros: ["成本低", "安装简单"], cons: ["容量受限"]}, {name: "4T4R", tag: "容量优先", specs: [{label: "下行峰值", value: "≈ 1.2 Gbps"}, {label: "单站成本", value: "高约 35%"}], pros: ["容量翻倍"], cons: ["功耗和重量更高"]}], "4T4R")`
  },
  {
    title: "Why something fails",
    lead: "「基站 ping 得通但连不上 OMC」— a symptom with several possible causes: Diagnosis, most likely first, each with how to confirm and fix.",
    code: `surface("omc-link")
root = Card(dx)
dx = Diagnosis([{cause: "TR-069 ACS 地址或端口错误", likelihood: "high", check: "在基站 Web 查看 \`ACS URL\`，与 OMC 北向地址比对。", fix: "改为 OMC 地址后重启 TR-069 进程。"}, {cause: "防火墙拦截 7547 / 8080", likelihood: "medium", check: "从基站侧 \`curl\` OMC 端口。", fix: "放通对应端口。"}, {cause: "证书或时间不同步", likelihood: "low", check: "对比基站与 OMC 时间。", fix: "配置 NTP 后重连。"}], "能 ping 通但未上线")`
  },
  {
    title: "Checks to work through",
    lead: "「主备切换前要检查哪些项」— things the user ticks off: Checklist, must-pass items marked critical; a warning Callout only for a real risk.",
    code: `surface("ha-precheck")
root = Card(col)
col = Column([list, risk])
list = Checklist([{title: "确认维护窗口", detail: "切换会造成 OMC 短暂中断。", critical: true}, {title: "两台节点状态正常", detail: "\`xomc-ha-manager status\` 显示 MASTER / BACKUP。", critical: true}, {title: "数据库复制无延迟"}, {title: "备份配置已导出"}], "切换前检查")
risk = Callout("出现双主时立即停止演练并联系支持。", "warning")`
  },
  {
    title: "Calculating or estimating",
    lead: "「这个站能覆盖多远」— a known formula with the user's numbers: Calculator. Inputs default to the user's values, the main result is primary, and a sweep shows the key trade-off.",
    code: `surface("coverage-calc")
root = Card(calc)
calc = Calculator([{key: "ptx", label: "发射功率", value: 43, unit: "dBm", min: 20, max: 49, step: 1}, {key: "gain", label: "天线增益", value: 15, unit: "dBi", min: 0, max: 21, step: 0.5}, {key: "sens", label: "接收灵敏度", value: -100, unit: "dBm", min: -125, max: -80, step: 1}, {key: "margin", label: "衰落+穿透余量", value: 20, unit: "dB", min: 0, max: 40, step: 1}, {key: "f", label: "频率", value: 3500, unit: "MHz", options: [{label: "900", value: 900}, {label: "1800", value: 1800}, {label: "3500", value: 3500}]}, {key: "n", label: "环境", value: 3.5, options: [{label: "郊区 n=3", value: 3}, {label: "城区 n=3.5", value: 3.5}, {label: "密集城区 n=4", value: 4}]}], [{key: "mapl", label: "最大允许路损", formula: "ptx + gain - sens - margin", unit: "dB", precision: 1}, {key: "d", label: "估算覆盖半径", formula: "10 ^ ((mapl - 32.45 - 20 * log10(f)) / (10 * n))", unit: "km", precision: 2, primary: true}], "单站覆盖估算", "对数距离路损模型：PL = 32.45 + 20·log10(f MHz) + 10·n·log10(d km)，n 为路损指数。未计地形、建筑遮挡和上行受限，用于方案初估，需以现场测试校准。", {input: "margin", output: "d"})`
  },
  {
    title: "Parallel ideas",
    lead: "「6G 对生活有什么影响」— points that are not a sequence: Highlights with icons.",
    code: `surface("6g-impact")
root = Card(tiles)
tiles = Highlights([{icon: "brain", title: "AI 原生网络", detail: "网络自己调度和修复。"}, {icon: "satellite", title: "空天地一体", detail: "海上、山区也有连接。"}, {icon: "eye", title: "通信感知融合", detail: "基站顺带感知位置和动作。"}, {icon: "stethoscope", title: "远程医疗", detail: "毫秒级时延支持远程操作。"}], 2)`
  },
  {
    title: "Numbers over time or by category",
    lead: "「上个月网络质量怎么样」— real series data: Metric tiles with trend, then a Chart.",
    code: `surface("kpi-month")
$/trend = [{label: "第1周", 掉话率: 0.42, 切换失败率: 1.1}, {label: "第2周", 掉话率: 0.38, 切换失败率: 0.9}, {label: "第3周", 掉话率: 0.51, 切换失败率: 1.4}, {label: "第4周", 掉话率: 0.33, 切换失败率: 0.8}]
root = Card(col)
col = Column([kpis, chart])
kpis = Row([k1, k2])
k1 = Metric("接通率", "99.2%", "+0.3%", "positive", trend=[98.6, 98.8, 98.7, 99.0, 99.2], weight=1)
k2 = Metric("平均时延", "38 ms", "+4 ms", "negative", weight=1)
chart = Chart("line", $/trend, "每周掉话率与切换失败率", "%")`
  },
  {
    title: "One topic, several angles",
    lead: "「1G 到 6G 的发展和影响」— different aspects of one topic: Tabs, each tab in its own shape.",
    code: `surface("g-history")
root = Card(tabs)
tabs = Tabs([{title: "演进", child: "line"}, {title: "6G 影响", child: "impact"}])
line = Timeline([{title: "1G 模拟语音", time: "1980s"}, {title: "2G 数字语音与短信", time: "1990s"}, {title: "4G 移动互联网", time: "2010s"}, {title: "6G 智能连接", time: "2030 前后", status: "current"}])
impact = Highlights([{icon: "bot", title: "智能体随时在线"}, {icon: "globe", title: "全球无缝覆盖"}], 2)`
  },
  {
    title: "A device and its specs",
    lead: "Specs of one product: a Figure when the knowledge base has its picture (the same path you would use in a Markdown image), then KeyValue.",
    code: `surface("nova-spec")
root = Card(col)
col = Column([photo, specs])
photo = Figure("/usr/local/agent-studio/data/knowledge-sets/Docs/Product-Document/Nova233/media/front.png", "Nova 233 前面板")
specs = KeyValue([{label: "频段", value: "B42 / B43"}, {label: "最大功率", value: "2 × 10 W"}, {label: "供电", value: "PoE++"}, {label: "防护", value: "IP67"}], 2)`
  },
  {
    title: "The user decides the next step",
    lead: "When the next step needs the user's choice and no formula applies: a small form; the button drafts the follow-up request.",
    code: `surface("next-step")
$/form = {scene: ""}
root = Card(col)
col = Column([scene, go])
scene = ChoicePicker("部署场景", "mutuallyExclusive", [{label: "室内工厂", value: "室内工厂"}, {label: "室外园区", value: "室外园区"}], $/form/scene, "chips")
go = Button(Text("按这个场景出方案"), "primary", Event("plan", {scene: $/form/scene}, userMessage=formatString("按\${/form/scene}场景给我一份部署方案")))`
  }
];

/**
 * Composition techniques: how A2UI's own mechanisms combine (data binding,
 * templates, grids, modals, media, formatting, actions). Each fragment is
 * tested to compile, pass the renderer's schema checks and render.
 */
export const A2UI_SKILL_TECHNIQUES: { title: string; lead: string; code: string }[] = [
  {
    title: "Live values through the data model",
    lead: "An input writes to a data path (`$/plan/users`); every component that reads that path — Text, Metric, Progress, Badge, Chart data — updates as the user drags or types, with no round trip. `formatString(\"…${/path}…\")` puts live values into text; functions nest inside it with named arguments. Bindings do not do arithmetic: for derived numbers use a Calculator.",
    code: `surface("live-licence")
$/plan = {users: 120, licences: 200}
root = Card(col)
col = Column([users, licences, use])
users = Slider("并发用户", 10, 500, $/plan/users)
licences = Slider("已购许可", 100, 1000, $/plan/licences)
use = Progress("许可占用", $/plan/users, $/plan/licences, caption=formatString("\${formatNumber(value: \${/plan/users}, decimals: 0)} / \${/plan/licences} 用户"))`
  },
  {
    title: "Repeating a template over data",
    lead: "`_template($/items, tpl)` as the children of a List, Row or Column renders `tpl` once per item; inside the template, `$name` reads the item's field (relative path) and `@index()` its position. Good for sites, products, people, steps — anything with several items of the same shape. A horizontal List wraps into a grid of equal cards.",
    code: `surface("site-cards")
$/sites = [{name: "雅加达-01", status: "在线", load: 72}, {name: "泗水-03", status: "告警", load: 91}, {name: "万隆-02", status: "在线", load: 35}]
root = List(_template($/sites, site), "horizontal")
site = Card(Column([Row([Icon("radio-tower", "brand"), Text(formatString("**\${name}** · \${status}"))], _, "center"), Progress("负载", $load, 100)]))`
  },
  {
    title: "Dashboards: cards side by side",
    lead: "The root can be any component. A Row of Cards with `weight` gives a dashboard whose panels share the width (they stack on a phone); a Column of Cards gives separate panels; a Card inside a Card becomes a tinted block. `Divider()` separates parts (`Divider(\"vertical\")` inside a Row).",
    code: `surface("ops-board")
root = Row([left, right])
left = Card(Column([Metric("在线率", "99.2%", "+0.3%", "positive"), Divider(), Metric("告警", "3 条", caption="均为次要")]), weight=2)
right = Card(Chart("bar", [{label: "雅加达", 告警: 2}, {label: "泗水", 告警: 1}, {label: "万隆", 告警: 0}], "各区告警"), weight=3)`
  },
  {
    title: "Detail on demand",
    lead: "Keep the surface short and put depth one click away: `Modal(trigger, content)` opens any component tree in a dialog from a Button; `Collapsible` expands in place; `Tabs` switch between views. A Button whose Event has no context and no userMessage only acts inside the card.",
    code: `surface("spec-detail")
root = Card(col)
col = Column([Row([Icon("cpu", "brand", 22), Text("**NL0402 BBU** · 4 × 10GE 前传", weight=1), more], _, "center")])
more = Modal(Button(Row([Icon("info"), Text("完整参数")], _, "center"), "borderless", Event("open_spec")), KeyValue([{label: "前传", value: "4 × 10GE SFP+"}, {label: "功耗", value: "< 100 W"}, {label: "供电", value: "-48 V DC"}], 2))`
  },
  {
    title: "Pictures, video, sound and icons",
    lead: "`Image` (variants icon, avatar, smallFeature, mediumFeature, largeFeature, header), `Figure` (an image with caption and zoom), `Video` and `AudioPlayer` take an https URL or a knowledge-base / conversation file path. A YouTube or Bilibili page shows as a play link. `Icon` goes anywhere: beside a title in a Row, inside a Button, in a template.",
    code: `surface("media")
root = Column([Row([Image("/usr/local/agent-studio/data/knowledge-sets/Docs/Product-Document/Nova233/media/front.png", "Nova 233", "contain", "smallFeature"), Column([Text("**Nova 233 安装视频**"), Text("立杆与抱箍安装，约 6 分钟", "caption")], weight=1)], _, "center"), Video("https://www.bilibili.com/video/BV1xx411c7mD")])`
  },
  {
    title: "Formatting values",
    lead: "`formatNumber(value, decimals?, grouping?)`, `formatCurrency(value, currency, decimals?)`, `formatDate(value, format)` and `pluralize` work on literals and bindings, alone or inside `formatString`. Dates are RFC 3339 strings.",
    code: `surface("formats")
$/order = {total: 128450.5, sites: 3, due: "2026-12-20T00:00:00Z"}
root = Card(KeyValue([{label: "合同金额", value: formatCurrency($/order/total, "CNY", 2)}, {label: "站点", value: formatString("\${/order/sites} 个")}, {label: "交付日期", value: formatDate($/order/due, "yyyy-MM-dd")}, {label: "单价", value: formatNumber(42816.83, 0, true)}], 2))`
  },
  {
    title: "Inputs, checks and actions",
    lead: "Inputs bind to the data model; checks (`?required`, `?email`, `?regex`, `?numeric`, `?length`, combined with `and` / `or` / `not`) mark fields, and checks on a Button disable it until they pass. An Event's `userMessage` is drafted into the message box for the user to send (`formatString` brings in the form values); `openUrl(\"https://…\")` opens a page in a new tab.",
    code: `surface("trial-form")
$/f = {email: "", sites: 1, agree: false}
root = Card(Column([email, sites, agree, Row([docs, go], "end")]))
email = TextField("联系邮箱", $/f/email, checks=[?required("请填写邮箱"), ?email("邮箱格式不对")])
sites = Slider("站点数", 1, 20, $/f/sites)
agree = CheckBox("已阅读试用条款", $/f/agree)
docs = Button(Text("查看条款"), "borderless", openUrl("https://www.example.com/terms"))
go = Button(Text("生成试用申请"), "primary", Event("apply", {email: $/f/email}, userMessage=formatString("帮我写一份 \${/f/sites} 个站点的试用申请，联系邮箱 \${/f/email}")), checks=[?and([required($/f/email), $/f/agree], "填写邮箱并勾选条款")])`
  }
];

const SHAPE_GUIDE = `| The content is… | Natural forms |
| --- | --- |
| a verdict, a yes/no, one result | \`Summary\` (tone = the verdict), or a lead \`Metric\` |
| a few figures it turns on | a \`Row\` of \`Metric\` tiles (\`trend\` for real series) |
| a choice between options | \`Compare\` (2–4, with \`recommend\`); \`Table\` for many options or attributes |
| a fault, symptom or "why" | \`Diagnosis\` |
| a procedure in order | \`Timeline\` (status for progress), \`CodeBlock\` for commands |
| checks to verify or prepare | \`Checklist\` |
| a calculation with a known method | \`Calculator\`; simple live values with inputs bound to the data model |
| parallel ideas, features, impacts | \`Highlights\`, or a List template of small Cards with an \`Icon\` |
| several items of the same shape (sites, products, people) | \`List\` / \`Row\` with \`_template\` over a data list |
| values over time, rankings, shares | \`Chart\`, \`Metric\` with \`trend\`, \`Progress\` |
| several views at once | a \`Row\` of \`Card\`s (dashboard), or \`Tabs\` |
| specs of one thing | \`KeyValue\`, with an \`Image\` / \`Figure\` if there is a picture |
| something best seen or heard | \`Image\`, \`Figure\`, \`Video\`, \`AudioPlayer\` |
| detail the user may skip | \`Collapsible\`, \`Modal\`, \`Tabs\` |
| statuses and tags | \`Badge\`, \`Icon\` with a tone |
| a choice or input the user must give next | \`ChoicePicker\`, \`TextField\`, \`CheckBox\`, \`Slider\`, \`DateTimeInput\` + \`Button\` |`;

const BUILDING_BLOCKS = `- **Layout** — \`Card\` (a panel; a card inside a card is a tinted block), \`Column\`, \`Row\` (children share the width by \`weight\`; \`justify\` / \`align\`), \`List\` (vertical or horizontal; with \`_template\` it repeats over data), \`Tabs\`, \`Modal\`, \`Collapsible\`, \`Divider\`.
- **Text and marks** — \`Text\` (Markdown; variant \`caption\` for small grey plain text), \`Icon\` (180 icons, tone and size), \`Badge\`, \`Callout\`, \`CodeBlock\`.
- **Answers and evidence** — \`Summary\`, \`Metric\`, \`KeyValue\`, \`Table\`, \`Chart\` (bar, hbar, line, area, pie, donut), \`Progress\`, \`Timeline\`, \`Compare\`, \`Checklist\`, \`Diagnosis\`, \`Highlights\`, \`Calculator\`.
- **Media** — \`Image\`, \`Figure\`, \`Video\`, \`AudioPlayer\`.
- **Inputs** — \`TextField\`, \`CheckBox\`, \`ChoicePicker\` (options and values are strings), \`Slider\`, \`DateTimeInput\`; each binds to a data path.
- **Actions** — \`Button\` with \`Event(name, context?, userMessage=…)\` (drafts a follow-up) or \`openUrl(url)\` (opens a page).
- **Functions** — \`formatString\`, \`formatNumber\`, \`formatCurrency\`, \`formatDate\`, \`pluralize\`; checks \`required\`, \`regex\`, \`length\`, \`numeric\`, \`email\` with \`and\` / \`or\` / \`not\`; \`@index()\` in templates.

Every component's properties that are not marked \`(static)\` accept a literal, a data binding (\`$/path\`) or a function call, so any component can show live or formatted values. Agent Studio's components (Summary, Metric, Compare…) are the quickest way to say common things well; when none fits, compose one from the primitives — a Row of an Icon and Text, a Card per item, a Column of Badges.`;

function block(item: { title: string; lead: string; code: string }): string {
  return `### ${item.title}

${item.lead}

\`\`\`
<a2ui>
${item.code}
</a2ui>
\`\`\``;
}

/**
 * Builds runtime-skills/a2ui/SKILL.md: agent-studio's design principles,
 * building blocks, composition techniques and patterns, followed by the A2UI
 * Express contract that @a2ui/agent generates for the portal catalog.
 * Regenerate with `npm run build:a2ui-skill` (agent-ui) after upgrading
 * @a2ui/* or changing the catalog; a test fails on drift.
 */
function fullContract(): string {
  const format = createA2uiExpressFormat();
  const generated = new SkillGenerator(format)
    .generateSkill({ name: "a2ui", description: "A2UI Express contract", catalogs: [a2uiCompileCatalog()] })
    .toMarkdown();
  return generated
    .replace(/^---\n[\s\S]*?\n---\n+/, "")
    .replace(/^# A2UI Express DSL Output Contract\n+/, "")
    .replace("You must output the user interface using A2UI Express.\n\n", "")
    // Every component repeats the same `weight` description; say it once.
    .replace(/\n {2}- weight: The relative weight of this component within a Row or Column\.[^\n]*/g, "")
    .replace(
      "Use these exact positional signatures to instantiate components. Do not output property keys:",
      "Use these exact positional signatures to instantiate components. Do not output property keys. `weight` (optional, static) is the flex-grow share of a direct child of a Row or Column, e.g. `weight=1` on each item to split a Row evenly:"
    )
    .trim();
}

/**
 * The contract's grammar and a one-line index of every component and
 * function: signature, allowed values and data shapes. Property notes and
 * worked examples are one command away (`validate-a2ui.mjs --describe Name`),
 * so SKILL.md stays small enough to read in one go.
 */
/** The first bracketed data shape in a note (`[{a, b?: [{c}]}]` or `{a, b}`), brackets balanced. */
function dataShape(text: string): string | undefined {
  const start = text.search(/\[\{|\{[a-z]/);
  if (start < 0) return undefined;
  let depth = 0;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (char === "[" || char === "{") depth += 1;
    else if (char === "]" || char === "}") {
      depth -= 1;
      if (depth === 0) return text.slice(start, index + 1);
    }
  }
  return undefined;
}

function contractIndex(contract: string): string {
  const head = contract.slice(0, contract.indexOf("## Positional Component Signatures")).trim();
  const entries = (heading: string) => {
    const start = contract.indexOf(heading);
    if (start < 0) return [];
    const next = contract.indexOf("\n## ", start + heading.length);
    const section = contract.slice(start, next < 0 ? undefined : next);
    return section.split("\n• ").slice(1).map((entry) => entry.split("\n"));
  };
  const componentLines = entries("## Positional Component Signatures").map(([signature, ...notes]) => {
    const extras: string[] = [];
    notes.forEach((note, index) => {
      const match = /^ {2}- ([A-Za-z]+): (.*)$/.exec(note);
      if (!match || match[1] === "Description") return;
      const [, prop, text] = match;
      // Basic components list item keys on the following lines: "List of maps keys:" then "* key - …".
      const keys: string[] = [];
      if (/List of maps keys:/.test(notes[index + 1] ?? "")) {
        for (const line of notes.slice(index + 2)) {
          const key = /^ {4}\* ([A-Za-z]+) -/.exec(line);
          if (!key) break;
          keys.push(key[1]);
        }
      }
      const choices = /Must be one of: (.*)$/.exec(text);
      const shape = dataShape(text);
      if (choices) extras.push(`${prop}: ${choices[1].replace(/'/g, "").split(", ").join("|")}`);
      else if (shape) extras.push(`${prop}: ${shape}`);
      else if (keys.length) extras.push(`${prop}: [{${keys.join(", ")}}]`);
    });
    const clean = signature.replace(/, weight\? \(static\)/, "");
    return `• ${clean}${extras.length ? ` — ${extras.join(" · ")}` : ""}`;
  });
  const functionLines = entries("## Positional Function Signatures").map(([signature]) => `• ${signature}`);
  return `${head}

## Components

Positional signatures; \`?\` marks optional arguments, \`(static)\` ones take a literal, never a \`$\` binding. Every component also takes \`weight=\` (static), its share of a Row or Column. After the dash: allowed values and data shapes.

${componentLines.join("\n")}

## Functions

${functionLines.join("\n")}`;
}

/** references/a2ui-techniques.md: the composition techniques with their worked examples. */
export function buildA2uiTechniquesMarkdown(): string {
  return `# A2UI composition techniques

Worked examples of the techniques listed in SKILL.md. Borrow the technique, not the content.

${A2UI_SKILL_TECHNIQUES.map(block).join("\n\n")}
`;
}

/** references/a2ui-patterns.md: example answers of common shapes. */
export function buildA2uiPatternsMarkdown(): string {
  return `# A2UI patterns

Example answers of common shapes, for the Agent Studio portal. They are fragments to combine and vary, not templates: a real answer often joins two, and an answer whose shape is not listed still follows the design steps in SKILL.md.

${A2UI_SKILL_EXAMPLES.map(block).join("\n\n")}
`;
}

/** references/a2ui-contract.md: the full generated contract with every property note. */
export function buildA2uiContractMarkdown(versions: { agent: string; webCore: string }): string {
  return `# A2UI Express contract (full)

Generated from @a2ui/agent ${versions.agent} and @a2ui/web_core ${versions.webCore}. SKILL.md has the same contract with shorter property notes.

${fullContract()}
`;
}

export function buildA2uiSkillMarkdown(versions: { agent: string; webCore: string }): string {
  return `---
name: a2ui
description: Native UI inside Agent Studio portal replies — cards, dashboards, live inputs, charts, comparisons, diagnoses, checklists, calculators, media, modals and forms, composed freely from the A2UI v1.0 catalog. Use only when this turn's runtime context says an A2UI renderer is available.
---

# Agent Studio A2UI

The Agent Studio portal renders A2UI v1.0 blocks inside your reply as native, theme-aware UI. A block is A2UI Express text between literal \`<a2ui>\` and \`</a2ui>\` lines inside your normal Markdown reply. The whole A2UI v1.0 basic catalog is available — layout, text, icons, images, video, audio, lists with templates, tabs, modals, inputs, buttons, data binding and every function — plus Agent Studio's components for answers (verdicts, metrics, comparisons, diagnoses, checklists, live calculators, charts, tables, timelines).

Use A2UI only when this turn's runtime context says "A2UI renderer: available". Other channels (DingTalk, Zendesk, CREST, API) show the raw text, so never write \`<a2ui>\` there.

## How to design

You are designing an interface for this answer, not filling a template. The form follows the content, so answers of different shapes look different.

1. **Read the shape.** Name what the answer is — a verdict, figures, a choice, a fault, a procedure, checks, a calculation, parallel ideas, a set of similar items, a series, several views, something to see or hear — and what the user will do with it.
2. **Compose the form.** Start from the table below, then combine freely: any component can be the root, components nest, cards sit side by side, templates repeat over data, inputs drive other components through the data model, detail hides in a Modal or Collapsible. When no ready-made component fits, build one from primitives.
3. **Lead with what matters.** The first thing the user sees should answer them: a Summary, a Metric row, a recommendation, a chart, a picture — whichever states it fastest. Component titles replace \`Text("### …")\` headings.
4. **Let it breathe.** Group what belongs together; push optional depth into Tabs, Collapsible or a Modal. The surface is at most 760 px wide and often on a phone: Rows hold 2–4 items and wrap.
5. **Make it live when it helps.** Inputs bound to the data model update other components instantly; a Calculator recomputes formulas you know (state the method and its limits in \`note\`). Prefer either over a form that asks the user to send values back.
6. **Callouts are for real caveats** — a risk, a must-not-do, an important condition (tone \`warning\` or \`danger\`). Not as a closing summary.
7. **Accurate data only.** Every number, name, status, image and link must come from the conversation, tools or knowledge you were given; never invent sample data or URLs.
8. **Around the UI.** Open the reply with one or two sentences of Markdown and do not restate the UI in Markdown. One block is usual; when the answer has distinct parts (say a comparison, then rollout steps), several blocks with Markdown between them read well — each block has its own \`surface\` id and data model.
9. **Next step.** When there is an obvious next request, add a Button whose \`userMessage\` is that request in the user's words; it is drafted into the message box, never sent automatically. Use \`openUrl\` for a page the user should open.
10. **Skip A2UI** for one- or two-sentence replies, casual chat, translations or rewrites of the user's text, and long prose the user will copy as a whole (emails, articles, documents, code files).
11. Write in the user's language. Never put secrets, tokens or other users' data in a block.

## Shape → form

Starting points, not rules:

${SHAPE_GUIDE}

## Building blocks

${BUILDING_BLOCKS}

## Composition techniques

${A2UI_SKILL_TECHNIQUES.map((item) => `- **${item.title}.** ${item.lead}`).join("\n")}

## Looking things up

The component index below gives every signature. For the components you pick, get their property notes, how their text renders and worked examples with:

\`\`\`bash
node <this skill's directory>/scripts/validate-a2ui.mjs --describe Calculator List Modal
\`\`\`

\`references/\` next to this file holds the same material as documents: \`a2ui-techniques.md\` (the techniques above, worked), \`a2ui-patterns.md\` (complete answers of common shapes), \`a2ui-gallery.md\` (the ~40 example cards that ship with A2UI v1.0, rewritten for this catalog; each lists the techniques it shows) and \`a2ui-contract.md\` (every property note).

## Writing rules

1. Start each block with \`surface("<short-unique-id>")\` and assign \`root\`. Each block is self-contained: set every value it binds and never update or delete a surface from an earlier reply.
2. Put data inline (\`Table([...], [[...]])\`) or in the data model (\`$/rows = [...]\` then \`Table([...], $/rows)\`); the data model reads better for longer lists and is required for bindings and templates. Quote map keys that are not plain identifiers — keys that start with a digit or contain spaces or symbols: \`{label: "雅加达", "4G": 120}\`.
3. In strings write \`\\n\` for a line break; a backslash at the end of a line is not a line continuation.
4. Inline Markdown (\*\*bold\*\*, [links](…), \`code\`) renders only in these properties: ${markdownPropertySummary()}. Every other text — titles, labels, units, tags, tab titles, \`Text\` caption — shows as typed, so keep Markdown out of it.
5. Give every check a message in the user's language, e.g. \`?required("请填写站点")\`.
6. Media and links: https URLs, or knowledge-base / conversation file paths exactly as in a Markdown image. No other schemes.
7. Before answering, validate every block and fix every ERROR (it also catches values the renderer would reject). The validator prints DESIGN HINT lines about overused or mismatched forms: apply the ones that fit this content and validate again (do not mention this to the user):

   \`\`\`bash
   node <this skill's directory>/scripts/validate-a2ui.mjs - <<'A2UI'
   <a2ui>
   ...
   </a2ui>
   A2UI
   \`\`\`

## A2UI Express contract

Generated from @a2ui/agent ${versions.agent} and @a2ui/web_core ${versions.webCore} for the full A2UI v1.0 basic catalog plus Agent Studio's components.

${contractIndex(fullContract())}
`;
}
