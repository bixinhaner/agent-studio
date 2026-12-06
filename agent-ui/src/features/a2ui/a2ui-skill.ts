import { SkillGenerator } from "@a2ui/agent";
import { A2UI_ALLOWED_COMPONENTS, a2uiCompileCatalog, createA2uiExpressFormat } from "./a2ui-catalog";

/**
 * Example cards in the skill. Each one is compiled by a test, so the skill
 * never teaches syntax the compiler rejects. They cover different kinds of
 * answers on purpose: the model should compose freely, not copy one layout.
 */
export const A2UI_SKILL_EXAMPLES: { title: string; lead: string; code: string }[] = [
  {
    title: "Recommendation between options",
    lead: "用户问「小区室分该选 2T2R 还是 4T4R」：一句话结论，其余放进卡片。",
    code: `surface("ant-choice")
root = Card(col)
col = Column([head, table, note, actions])
head = Row([Text("### 2T2R vs 4T4R"), Badge("推荐 4T4R", "brand")], "spaceBetween")
table = Table(["方案", "下行峰值", "单站成本", "适合"], [["2T2R", "≈ 600 Mbps", "低", "低话务、覆盖为主"], ["**4T4R**", "≈ 1.2 Gbps", "高约 35%", "高话务、容量为主"]], "按 100 MHz 带宽估算", "4T4R")
note = Callout("若站点上行受限，4T4R 带来的收益主要在下行。", "info")
actions = Row([pick2, pick4])
pick2 = Button(Text("按 2T2R 出配置"), "default", Event("choose", {option: "2T2R"}, userMessage="按 2T2R 给我一份站点配置清单"))
pick4 = Button(Text("按 4T4R 出配置"), "primary", Event("choose", {option: "4T4R"}, userMessage="按 4T4R 给我一份站点配置清单"))`
  },
  {
    title: "Troubleshooting procedure",
    lead: "用户问「基站频繁掉线怎么排查」：按顺序的步骤、命令和风险提示。",
    code: `surface("drop-debug")
root = Card(col)
col = Column([title, steps, cmd, warn])
title = Text("### 掉线排查顺序")
steps = Timeline([{title: "看告警", detail: "OMC 中筛选 **S1 链路断开** 与 **时钟失步**。", status: "current"}, {title: "查传输", detail: "确认回传链路丢包 < 0.1%。", status: "todo"}, {title: "查 GPS", detail: "可见星数 ≥ 4，锁定状态正常。", status: "todo"}, {title: "抓日志", detail: "复现后导出 eNB 日志给支持团队。", status: "todo"}])
cmd = CodeBlock("ping -c 100 <MME地址>", "bash", "检查回传丢包")
warn = Callout("不要在业务高峰重启基站。", "warning")`
  },
  {
    title: "Numbers, trends and status",
    lead: "用户问「上个月网络质量怎么样」：头条指标 + 趋势图。",
    code: `surface("kpi-month")
$/trend = [{label: "第1周", 掉话率: 0.42, 切换失败率: 1.1}, {label: "第2周", 掉话率: 0.38, 切换失败率: 0.9}, {label: "第3周", 掉话率: 0.51, 切换失败率: 1.4}, {label: "第4周", 掉话率: 0.33, 切换失败率: 0.8}]
root = Card(col)
col = Column([kpis, chart])
kpis = Row([k1, k2, k3])
k1 = Metric("接通率", "99.2%", "+0.3%", "positive", trend=[98.6, 98.8, 98.7, 99.0, 99.2], weight=1)
k2 = Metric("掉话率", "0.41%", "-0.05%", "positive", weight=1)
k3 = Metric("平均时延", "38 ms", "+4 ms", "negative", weight=1)
chart = Chart("line", $/trend, "每周掉话率与切换失败率", "%")`
  },
  {
    title: "Specifications and facts",
    lead: "用户问某型号的参数：键值表，不要写成长段落。",
    code: `surface("spec-sheet")
root = Card(col)
col = Column([head, specs, more])
head = Row([Text("### Nova 233 规格"), Badge("室外型", "info")], "spaceBetween")
specs = KeyValue([{label: "频段", value: "B42 / B43"}, {label: "最大功率", value: "2 × 10 W"}, {label: "带宽", value: "最高 **100 MHz**"}, {label: "供电", value: "PoE++ / DC -48V"}, {label: "防护", value: "IP67"}, {label: "重量", value: "≈ 6 kg"}], 2)
more = Collapsible("安装限制", Text("- 抱杆直径 50–110 mm\\n- 工作温度 -40 ~ 55 ℃"))`
  },
  {
    title: "Collecting parameters for the next step",
    lead: "需要用户补充信息时：给一个小表单，按钮把填好的值带进下一条消息。",
    code: `surface("link-form")
$/form = {freq: "", distance: "", height: ""}
root = Card(col)
col = Column([title, freq, distance, height, go])
title = Text("### 链路预算参数")
freq = TextField("频率 (MHz)", $/form/freq, "例如 3500", "number", checks=[?required("请填写频率")])
distance = TextField("距离 (km)", $/form/distance, "例如 2", "number")
height = TextField("天线挂高 (m)", $/form/height, "例如 30", "number")
go = Button(Text("计算链路预算"), "primary", Event("calc", {freq: $/form/freq}, userMessage=formatString("请按频率 \${/form/freq} MHz、距离 \${/form/distance} km、挂高 \${/form/height} m 计算链路预算")))`
  },
  {
    title: "Composition: share and progress",
    lead: "部分占比和进度可以组合使用。",
    code: `surface("rollout")
root = Card(col)
col = Column([title, mix, p1, p2])
title = Text("### 升级进度")
mix = Chart("donut", [{label: "已升级", 站点: 128}, {label: "升级中", 站点: 12}, {label: "待升级", 站点: 60}], "站点状态", "个")
p1 = Progress("雅加达", 86, 100, "success")
p2 = Progress("泗水", 41, 100, "warning", "41 / 100，传输待扩容")`
  }
];

const COMPONENT_GUIDE = `| Content in the answer | Use |
| --- | --- |
| options, products or plans compared on several attributes | \`Table\` (highlight the recommended row) |
| headline numbers, KPIs, totals, before/after | a \`Row\` of \`Metric\`s (add \`trend=[…]\` when you have the history) |
| values over time, rankings, category comparisons, parts of a whole | \`Chart\` (line/area, hbar, bar, pie/donut) |
| ordered steps, procedures, rollout plans, history, schedules | \`Timeline\` (status for progress, time for dates) |
| specs, parameters, facts about one thing | \`KeyValue\` |
| status, category, verdict tags | \`Badge\` |
| completion, quota, share of a target | \`Progress\` |
| a conclusion, tip, risk, caveat or must-not-do | \`Callout\` with the matching tone |
| commands, configuration, code the user will copy | \`CodeBlock\` |
| secondary detail the user may skip | \`Collapsible\` |
| alternative views of the same topic (by region, by role) | \`Tabs\` |
| the user must pick, fill in or tick something next | \`Button\`, \`TextField\`, \`ChoicePicker\`, \`CheckBox\`, \`Slider\`, \`DateTimeInput\` |`;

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
description: Native UI cards (tables, charts, metrics, timelines, callouts, forms) inside Agent Studio portal replies. Use only when this turn's runtime context says an A2UI renderer is available.
---

# Agent Studio A2UI cards

The Agent Studio portal renders A2UI v1.0 blocks inside your reply as native, theme-aware UI: tables, charts, metric tiles, timelines, callouts, key-value sheets, code blocks, buttons and form fields. A block is A2UI Express text between literal \`<a2ui>\` and \`</a2ui>\` lines inside your normal Markdown reply.

Use A2UI only when this turn's runtime context says "A2UI renderer: available". Other channels (DingTalk, Zendesk, CREST, API) show the raw text, so never write \`<a2ui>\` there.

## Design principles

1. **Structure goes in the card.** Whenever an answer has structure — options to compare, numbers, a trend, steps, a plan, specs, statuses, risks, several parallel points — present that structure as one card instead of Markdown bullets or tables. You decide the layout; there is no fixed template.
2. **Lead, card, follow-up.** Open with one or two sentences of Markdown that give the direct answer or conclusion, put the substance in the card, and add a short Markdown note after it only if needed. Do not repeat the card's content in Markdown and do not describe the card.
3. **Pick components by the content's job** (guide below). Prefer the most specific component: a comparison is a \`Table\`, not Text rows; a number that matters is a \`Metric\`; a sequence is a \`Timeline\`; a risk is a \`Callout\`.
4. **Keep it scannable.** One card per reply, usually 3–8 top-level parts. Short labels, no paragraphs longer than three lines inside the card. Put long or optional detail in a \`Collapsible\`. The card is at most 760 px wide and often viewed on a phone, so keep Rows to 2–4 items.
5. **Accurate data only.** Every number, name and status in a card must come from the conversation, tools or knowledge you were given; never invent sample data to fill a chart or table. If you only have two or three numbers, use Metrics instead of a Chart.
6. **Offer the next step when there is an obvious one** with a Button whose \`userMessage\` is the complete first-person request the user would send next. Buttons draft that text into the user's message box; nothing is sent until the user sends it.
7. **Skip the card** for one- or two-sentence replies, casual chat, translations or rewrites of the user's text, and long prose the user will copy as a whole (emails, articles, full documents, code files). Those stay plain Markdown.
8. Write the card in the user's language. Never put secrets, tokens, internal file paths or other users' data in a card.

## Component guide

${COMPONENT_GUIDE}

Text, Row, Column, List, Card and Divider lay things out; \`Text\` renders Markdown (\`Text("### 标题")\` for a heading, variant \`caption\` for small grey text).

## Writing rules

1. Start each block with \`surface("<short-unique-id>")\` and a \`root = Card(...)\`. Each block is self-contained: set every value it binds and never update or delete a surface from an earlier reply.
2. Only these components exist: ${A2UI_ALLOWED_COMPONENTS.join(", ")}. There are no images, icons, video, audio or \`openUrl\`.
3. Put data inline (\`Table([...], [[...]])\`) or in the data model (\`$/rows = [...]\` then \`Table([...], $/rows)\`) — the data model reads better for longer lists.
   Quote map keys that are not plain identifiers — keys that start with a digit or contain spaces or symbols: \`{label: "雅加达", "4G": 120, "5G": 80}\`.
4. In strings write \`\\n\` for a line break; a backslash at the end of a line is not a line continuation.
5. \`userMessage\` may bring in form values with \`formatString("… \${/form/site} …")\`.
6. Give every check a message in the user's language, e.g. \`?required("请填写站点")\`. Checks only mark fields; they never block a button.
7. Before answering, validate the block once and fix every error it reports (do not mention this to the user):

   \`\`\`bash
   node <this skill's directory>/scripts/validate-a2ui.mjs - <<'A2UI'
   <a2ui>
   ...
   </a2ui>
   A2UI
   \`\`\`

## Examples

These show different kinds of answers; combine components freely for yours.

${examples}

## A2UI Express contract

Generated from @a2ui/agent ${versions.agent} and @a2ui/web_core ${versions.webCore} for the A2UI v1.0 basic catalog (limited to the components above) plus Agent Studio's components.

${contract}
`;
}
