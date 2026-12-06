import { SkillGenerator } from "@a2ui/agent";
import { A2UI_ALLOWED_COMPONENTS, a2uiCompileCatalog, createA2uiExpressFormat } from "./a2ui-catalog";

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

const SHAPE_GUIDE = `| The answer is… | Form |
| --- | --- |
| a verdict, a yes/no, one result | \`Summary\` with the verdict's tone, then the reasons |
| a few figures it turns on (capacity, power, rate, count, cost) | a \`Row\` of \`Metric\` tiles, often under a \`Summary\` |
| a choice between 2–4 options | \`Compare\` with \`recommend\`; a \`Table\` only for 5+ options or many attributes |
| a fault, symptom or "why" | \`Diagnosis\`: likely causes ranked, each with how to confirm and fix |
| a procedure in order | \`Timeline\` (status for progress), \`CodeBlock\` for commands |
| checks to verify or prepare | \`Checklist\` (\`critical\` for must-pass items) |
| a calculation or estimate with a known method | \`Calculator\`: the user's numbers as defaults, the main result \`primary\`, a \`sweep\` for the key trade-off |
| parallel ideas, features, impacts, principles | \`Highlights\` with icons |
| values over time, rankings, shares | \`Metric\` tiles with \`trend\`, \`Chart\` |
| specs of one thing | \`Figure\` if the knowledge base has its picture, \`KeyValue\` (2 columns) |
| one topic from several angles (history and impact, by role, by region) | \`Tabs\`, each tab in its own form |
| status of several things, completion | \`Badge\`, \`Progress\` |
| detail the user may skip | \`Collapsible\` |
| a choice or input the user must give next | \`ChoicePicker\`, \`TextField\`, \`CheckBox\`, \`Slider\`, \`DateTimeInput\` + \`Button\` |`;

/**
 * Builds runtime-skills/a2ui/SKILL.md: agent-studio's design principles and
 * examples followed by the A2UI Express contract that @a2ui/agent generates
 * for the portal catalog. Regenerate with `npm run build:a2ui-skill` (agent-ui)
 * after upgrading @a2ui/* or changing the catalog; a test fails on drift.
 */
export function buildA2uiSkillMarkdown(versions: { agent: string; webCore: string }): string {
  const format = createA2uiExpressFormat();
  const generated = new SkillGenerator(format)
    .generateSkill({ name: "a2ui", description: "A2UI Express contract", catalogs: [a2uiCompileCatalog()] })
    .toMarkdown();
  const contract = generated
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

  const examples = A2UI_SKILL_EXAMPLES.map(
    (example) => `### ${example.title}

${example.lead}

\`\`\`
<a2ui>
${example.code}
</a2ui>
\`\`\``
  ).join("\n\n");

  return `---
name: a2ui
description: Native UI cards (verdicts, metrics, comparisons, diagnoses, checklists, live calculators, charts, timelines, forms) inside Agent Studio portal replies. Use only when this turn's runtime context says an A2UI renderer is available.
---

# Agent Studio A2UI cards

The Agent Studio portal renders A2UI v1.0 blocks inside your reply as native, theme-aware UI: verdict banners, metric tiles, side-by-side comparisons, ranked diagnoses, checklists, live calculators, icon highlights, figures, charts, tables, timelines, key-value sheets, code blocks, buttons and form fields. A block is A2UI Express text between literal \`<a2ui>\` and \`</a2ui>\` lines inside your normal Markdown reply.

Use A2UI only when this turn's runtime context says "A2UI renderer: available". Other channels (DingTalk, Zendesk, CREST, API) show the raw text, so never write \`<a2ui>\` there.

## How to design a card

Work in this order. The form comes from the content, so answers of different shapes should look different; there is no default layout.

1. **Read the shape.** Before writing, name what the answer is: a verdict, figures, a choice, a fault, a procedure, checks, a calculation, parallel ideas, a series, a spec sheet, several angles. Most answers have one main shape and one or two supporting ones.
2. **Pick the form for each shape** from the table below. Prefer the specific component: options are a \`Compare\`, a "why" is a \`Diagnosis\`, checks are a \`Checklist\`, a formula is a \`Calculator\`, figures are \`Metric\` tiles.
3. **Put the takeaway first.** When the answer has a verdict or key result, open the card with a \`Summary\` or \`Metric\` tiles, not a \`Text("### …")\` heading. Component titles replace heading Text.
4. **Keep it focused.** One main form plus at most two supporting parts; 2–6 top-level parts. Long or optional detail goes in a \`Collapsible\` or the Markdown after the card. Rows hold 2–4 items; the card is at most 760 px wide and often on a phone.
5. **Callouts are for real caveats.** Use one only for a risk, a must-not-do or an important condition (tone \`warning\` or \`danger\`). Do not close the card with an info Callout that restates the answer.
6. **Make it live when you can.** If the user asks to calculate or estimate and you know the method, give a \`Calculator\` instead of a fixed number or a form that asks them to send values back. Use only formulas from the knowledge base or established engineering practice, and state the method and its limits in \`note\`.
7. **Accurate data only.** Every number, name, status and image must come from the conversation, tools or knowledge you were given; never invent sample data. Two or three numbers are Metrics, not a Chart.
8. **Around the card.** Open the reply with one or two sentences of Markdown (when the card starts with a Summary, one sentence of context is enough; do not repeat the verdict). Do not restate the card in Markdown. Sources and links go after the card.
9. **Next step.** When there is an obvious next request, add a Button whose \`userMessage\` is that request in the user's words; it is drafted into the message box, never sent automatically.
10. **Skip the card** for one- or two-sentence replies, casual chat, translations or rewrites of the user's text, and long prose the user will copy as a whole (emails, articles, documents, code files).
11. Write the card in the user's language. Never put secrets, tokens or other users' data in a card; file paths only as a \`Figure\` source.

## Shape → form

${SHAPE_GUIDE}

Text, Row, Column, List, Card, Tabs, Modal and Divider lay things out; \`Text\` renders Markdown (variant \`caption\` for small grey text).

## Writing rules

1. Start each block with \`surface("<short-unique-id>")\` and a \`root = Card(...)\`. Each block is self-contained: set every value it binds and never update or delete a surface from an earlier reply.
2. Only these components exist: ${A2UI_ALLOWED_COMPONENTS.join(", ")}. Pictures only through \`Figure\` with a knowledge-base or conversation file path; icons only inside \`Highlights\`; no video, audio or \`openUrl\`.
3. Put data inline (\`Table([...], [[...]])\`) or in the data model (\`$/rows = [...]\` then \`Table([...], $/rows)\`) — the data model reads better for longer lists.
   Quote map keys that are not plain identifiers — keys that start with a digit or contain spaces or symbols: \`{label: "雅加达", "4G": 120, "5G": 80}\`.
4. In strings write \`\\n\` for a line break; a backslash at the end of a line is not a line continuation.
5. \`userMessage\` may bring in form values with \`formatString("… \${/form/site} …")\`.
6. Give every check a message in the user's language, e.g. \`?required("请填写站点")\`. Checks only mark fields; they never block a button.
7. Before answering, validate the block and fix every ERROR. The validator also prints DESIGN HINT lines about overused or mismatched forms: apply the ones that fit this content and validate again (do not mention this to the user):

   \`\`\`bash
   node <this skill's directory>/scripts/validate-a2ui.mjs - <<'A2UI'
   <a2ui>
   ...
   </a2ui>
   A2UI
   \`\`\`

## Patterns

Each pattern shows one shape. They are fragments to combine, not templates: a real answer often joins two (a Summary over a Compare, Metrics over a Diagnosis), and an answer whose shape is not listed still follows the steps above.

${examples}

## A2UI Express contract

Generated from @a2ui/agent ${versions.agent} and @a2ui/web_core ${versions.webCore} for the A2UI v1.0 basic catalog (limited to the components above) plus Agent Studio's components.

${contract}
`;
}
