---
name: a2ui
description: Native UI inside Agent Studio portal replies — cards, dashboards, live inputs, charts, comparisons, diagnoses, checklists, calculators, media, modals and forms, composed freely from the A2UI v1.0 catalog. Use only when this turn's runtime context says an A2UI renderer is available.
---

# Agent Studio A2UI

The Agent Studio portal renders A2UI v1.0 blocks inside your reply as native, theme-aware UI. A block is A2UI Express text between literal `<a2ui>` and `</a2ui>` lines inside your normal Markdown reply. The whole A2UI v1.0 basic catalog is available — layout, text, icons, images, video, audio, lists with templates, tabs, modals, inputs, buttons, data binding and every function — plus Agent Studio's components for answers (verdicts, metrics, comparisons, diagnoses, checklists, live calculators, charts, tables, timelines).

Use A2UI only when this turn's runtime context says "A2UI renderer: available". Other channels (DingTalk, Zendesk, CREST, API) show the raw text, so never write `<a2ui>` there.

## How to design

You are designing an interface for this answer, not filling a template. The form follows the content, so answers of different shapes look different.

1. **Read the shape.** Name what the answer is — a verdict, figures, a choice, a fault, a procedure, checks, a calculation, parallel ideas, a set of similar items, a series, several views, something to see or hear — and what the user will do with it.
2. **Compose the form.** Start from the table below, then combine freely: any component can be the root, components nest, cards sit side by side, templates repeat over data, inputs drive other components through the data model, detail hides in a Modal or Collapsible. When no ready-made component fits, build one from primitives.
3. **Lead with what matters.** The first thing the user sees should answer them: a Summary, a Metric row, a recommendation, a chart, a picture — whichever states it fastest. Component titles replace `Text("### …")` headings.
4. **Let it breathe.** Group what belongs together; push optional depth into Tabs, Collapsible or a Modal. The surface is at most 760 px wide and often on a phone: Rows hold 2–4 items and wrap.
5. **Make it live when it helps.** Inputs bound to the data model update other components instantly; a Calculator recomputes formulas you know (state the method and its limits in `note`). Prefer either over a form that asks the user to send values back.
6. **Callouts are for real caveats** — a risk, a must-not-do, an important condition (tone `warning` or `danger`). Not as a closing summary.
7. **Accurate data only.** Every number, name, status, image and link must come from the conversation, tools or knowledge you were given; never invent sample data or URLs.
8. **Around the UI.** Open the reply with one or two sentences of Markdown and do not restate the UI in Markdown. One block is usual; when the answer has distinct parts (say a comparison, then rollout steps), several blocks with Markdown between them read well — each block has its own `surface` id and data model.
9. **Next step.** When there is an obvious next request, add a Button whose `userMessage` is that request in the user's words; it is drafted into the message box, never sent automatically. Use `openUrl` for a page the user should open.
10. **Skip A2UI** for one- or two-sentence replies, casual chat, translations or rewrites of the user's text, and long prose the user will copy as a whole (emails, articles, documents, code files).
11. Write in the user's language. Never put secrets, tokens or other users' data in a block.

## Shape → form

Starting points, not rules:

| The content is… | Natural forms |
| --- | --- |
| a verdict, a yes/no, one result | `Summary` (tone = the verdict), or a lead `Metric` |
| a few figures it turns on | a `Row` of `Metric` tiles (`trend` for real series) |
| a choice between options | `Compare` (2–4, with `recommend`); `Table` for many options or attributes |
| a fault, symptom or "why" | `Diagnosis` |
| a procedure in order | `Timeline` (status for progress), `CodeBlock` for commands |
| checks to verify or prepare | `Checklist` |
| a calculation with a known method | `Calculator`; simple live values with inputs bound to the data model |
| parallel ideas, features, impacts | `Highlights`, or a List template of small Cards with an `Icon` |
| several items of the same shape (sites, products, people) | `List` / `Row` with `_template` over a data list |
| values over time, rankings, shares | `Chart`, `Metric` with `trend`, `Progress` |
| several views at once | a `Row` of `Card`s (dashboard), or `Tabs` |
| specs of one thing | `KeyValue`, with an `Image` / `Figure` if there is a picture |
| something best seen or heard | `Image`, `Figure`, `Video`, `AudioPlayer` |
| detail the user may skip | `Collapsible`, `Modal`, `Tabs` |
| statuses and tags | `Badge`, `Icon` with a tone |
| a choice or input the user must give next | `ChoicePicker`, `TextField`, `CheckBox`, `Slider`, `DateTimeInput` + `Button` |

## Building blocks

- **Layout** — `Card` (a panel; a card inside a card is a tinted block), `Column`, `Row` (children share the width by `weight`; `justify` / `align`), `List` (vertical or horizontal; with `_template` it repeats over data), `Tabs`, `Modal`, `Collapsible`, `Divider`.
- **Text and marks** — `Text` (Markdown; variant `caption` for small grey text), `Icon` (180 icons, tone and size), `Badge`, `Callout`, `CodeBlock`.
- **Answers and evidence** — `Summary`, `Metric`, `KeyValue`, `Table`, `Chart` (bar, hbar, line, area, pie, donut), `Progress`, `Timeline`, `Compare`, `Checklist`, `Diagnosis`, `Highlights`, `Calculator`.
- **Media** — `Image`, `Figure`, `Video`, `AudioPlayer`.
- **Inputs** — `TextField`, `CheckBox`, `ChoicePicker` (options and values are strings), `Slider`, `DateTimeInput`; each binds to a data path.
- **Actions** — `Button` with `Event(name, context?, userMessage=…)` (drafts a follow-up) or `openUrl(url)` (opens a page).
- **Functions** — `formatString`, `formatNumber`, `formatCurrency`, `formatDate`, `pluralize`; checks `required`, `regex`, `length`, `numeric`, `email` with `and` / `or` / `not`; `@index()` in templates.

Every component's properties that are not marked `(static)` accept a literal, a data binding (`$/path`) or a function call, so any component can show live or formatted values. Agent Studio's components (Summary, Metric, Compare…) are the quickest way to say common things well; when none fits, compose one from the primitives — a Row of an Icon and Text, a Card per item, a Column of Badges.

## Composition techniques

### Live values through the data model

An input writes to a data path (`$/plan/users`); every component that reads that path — Text, Metric, Progress, Badge, Chart data — updates as the user drags or types, with no round trip. `formatString("…${/path}…")` puts live values into text; functions nest inside it with named arguments. Bindings do not do arithmetic: for derived numbers use a Calculator.

```
<a2ui>
surface("live-licence")
$/plan = {users: 120, licences: 200}
root = Card(col)
col = Column([users, licences, use])
users = Slider("并发用户", 10, 500, $/plan/users)
licences = Slider("已购许可", 100, 1000, $/plan/licences)
use = Progress("许可占用", $/plan/users, $/plan/licences, caption=formatString("${formatNumber(value: ${/plan/users}, decimals: 0)} / ${/plan/licences} 用户"))
</a2ui>
```

### Repeating a template over data

`_template($/items, tpl)` as the children of a List, Row or Column renders `tpl` once per item; inside the template, `$name` reads the item's field (relative path) and `@index()` its position. Good for sites, products, people, steps — anything with several items of the same shape. A horizontal List wraps into a grid of equal cards.

```
<a2ui>
surface("site-cards")
$/sites = [{name: "雅加达-01", status: "在线", load: 72}, {name: "泗水-03", status: "告警", load: 91}, {name: "万隆-02", status: "在线", load: 35}]
root = List(_template($/sites, site), "horizontal")
site = Card(Column([Row([Icon("radio-tower", "brand"), Text(formatString("**${name}** · ${status}"))], _, "center"), Progress("负载", $load, 100)]))
</a2ui>
```

### Dashboards: cards side by side

The root can be any component. A Row of Cards with `weight` gives a dashboard whose panels share the width (they stack on a phone); a Column of Cards gives separate panels; a Card inside a Card becomes a tinted block. `Divider()` separates parts (`Divider("vertical")` inside a Row).

```
<a2ui>
surface("ops-board")
root = Row([left, right])
left = Card(Column([Metric("在线率", "99.2%", "+0.3%", "positive"), Divider(), Metric("告警", "3 条", caption="均为次要")]), weight=2)
right = Card(Chart("bar", [{label: "雅加达", 告警: 2}, {label: "泗水", 告警: 1}, {label: "万隆", 告警: 0}], "各区告警"), weight=3)
</a2ui>
```

### Detail on demand

Keep the surface short and put depth one click away: `Modal(trigger, content)` opens any component tree in a dialog from a Button; `Collapsible` expands in place; `Tabs` switch between views. A Button whose Event has no context and no userMessage only acts inside the card.

```
<a2ui>
surface("spec-detail")
root = Card(col)
col = Column([Row([Icon("cpu", "brand", 22), Text("**NL0402 BBU** · 4 × 10GE 前传", weight=1), more], _, "center")])
more = Modal(Button(Row([Icon("info"), Text("完整参数")], _, "center"), "borderless", Event("open_spec")), KeyValue([{label: "前传", value: "4 × 10GE SFP+"}, {label: "功耗", value: "< 100 W"}, {label: "供电", value: "-48 V DC"}], 2))
</a2ui>
```

### Pictures, video, sound and icons

`Image` (variants icon, avatar, smallFeature, mediumFeature, largeFeature, header), `Figure` (an image with caption and zoom), `Video` and `AudioPlayer` take an https URL or a knowledge-base / conversation file path. A YouTube or Bilibili page shows as a play link. `Icon` goes anywhere: beside a title in a Row, inside a Button, in a template.

```
<a2ui>
surface("media")
root = Column([Row([Image("/usr/local/agent-studio/data/knowledge-sets/Docs/Product-Document/Nova233/media/front.png", "Nova 233", "contain", "smallFeature"), Column([Text("**Nova 233 安装视频**"), Text("立杆与抱箍安装，约 6 分钟", "caption")], weight=1)], _, "center"), Video("https://www.bilibili.com/video/BV1xx411c7mD")])
</a2ui>
```

### Formatting values

`formatNumber(value, decimals?, grouping?)`, `formatCurrency(value, currency, decimals?)`, `formatDate(value, format)` and `pluralize` work on literals and bindings, alone or inside `formatString`. Dates are RFC 3339 strings.

```
<a2ui>
surface("formats")
$/order = {total: 128450.5, sites: 3, due: "2026-12-20T00:00:00Z"}
root = Card(KeyValue([{label: "合同金额", value: formatCurrency($/order/total, "CNY", 2)}, {label: "站点", value: formatString("${/order/sites} 个")}, {label: "交付日期", value: formatDate($/order/due, "yyyy-MM-dd")}, {label: "单价", value: formatNumber(42816.83, 0, true)}], 2))
</a2ui>
```

### Inputs, checks and actions

Inputs bind to the data model; checks (`?required`, `?email`, `?regex`, `?numeric`, `?length`, combined with `and` / `or` / `not`) mark fields, and checks on a Button disable it until they pass. An Event's `userMessage` is drafted into the message box for the user to send (`formatString` brings in the form values); `openUrl("https://…")` opens a page in a new tab.

```
<a2ui>
surface("trial-form")
$/f = {email: "", sites: 1, agree: false}
root = Card(Column([email, sites, agree, Row([docs, go], "end")]))
email = TextField("联系邮箱", $/f/email, checks=[?required("请填写邮箱"), ?email("邮箱格式不对")])
sites = Slider("站点数", 1, 20, $/f/sites)
agree = CheckBox("已阅读试用条款", $/f/agree)
docs = Button(Text("查看条款"), "borderless", openUrl("https://www.example.com/terms"))
go = Button(Text("生成试用申请"), "primary", Event("apply", {email: $/f/email}, userMessage=formatString("帮我写一份 ${/f/sites} 个站点的试用申请，联系邮箱 ${/f/email}")), checks=[?and([required($/f/email), $/f/agree], "填写邮箱并勾选条款")])
</a2ui>
```

## Patterns

Answers of common shapes. They are fragments to combine and vary, not templates: a real answer often joins two, and an answer whose shape is not listed still follows the steps above.

### A verdict and the numbers behind it

「NL0402 能接几个 RRU，功耗多少」— the answer is a result plus a few figures: Summary, then Metric tiles.

```
<a2ui>
surface("bbu-capacity")
root = Card(col)
col = Column([verdict, kpis, notes])
verdict = Summary("最多直连 **4 台** RRU", "每个 10GE 前传口直连 1 台；经 rHUB 扩展时按版本另算。", "success", ["BaiBNN 2.7"])
kpis = Row([m1, m2, m3])
m1 = Metric("前传光口", "4 个", caption="10GE SFP+", weight=1)
m2 = Metric("5G 单模功耗", "< 100 W", caption="规格上限", weight=1)
m3 = Metric("双模功耗", "< 150 W", caption="规格上限", weight=1)
notes = KeyValue([{label: "未给出", value: "典型功耗"}, {label: "扩展方式", value: "rHUB 级联"}], 2)
</a2ui>
```

### Choosing between options

「室分选 2T2R 还是 4T4R」— 2–4 options: Compare side by side, the pick highlighted, pros and cons per option.

```
<a2ui>
surface("ant-choice")
root = Card(col)
col = Column([pick, options])
pick = Summary("高话务场景选 **4T4R**", "上行受限的站点收益主要在下行。", "brand")
options = Compare([{name: "2T2R", tag: "覆盖优先", specs: [{label: "下行峰值", value: "≈ 600 Mbps"}, {label: "单站成本", value: "基准"}], pros: ["成本低", "安装简单"], cons: ["容量受限"]}, {name: "4T4R", tag: "容量优先", specs: [{label: "下行峰值", value: "≈ 1.2 Gbps"}, {label: "单站成本", value: "高约 35%"}], pros: ["容量翻倍"], cons: ["功耗和重量更高"]}], "4T4R")
</a2ui>
```

### Why something fails

「基站 ping 得通但连不上 OMC」— a symptom with several possible causes: Diagnosis, most likely first, each with how to confirm and fix.

```
<a2ui>
surface("omc-link")
root = Card(dx)
dx = Diagnosis([{cause: "TR-069 ACS 地址或端口错误", likelihood: "high", check: "在基站 Web 查看 `ACS URL`，与 OMC 北向地址比对。", fix: "改为 OMC 地址后重启 TR-069 进程。"}, {cause: "防火墙拦截 7547 / 8080", likelihood: "medium", check: "从基站侧 `curl` OMC 端口。", fix: "放通对应端口。"}, {cause: "证书或时间不同步", likelihood: "low", check: "对比基站与 OMC 时间。", fix: "配置 NTP 后重连。"}], "能 ping 通但未上线")
</a2ui>
```

### Checks to work through

「主备切换前要检查哪些项」— things the user ticks off: Checklist, must-pass items marked critical; a warning Callout only for a real risk.

```
<a2ui>
surface("ha-precheck")
root = Card(col)
col = Column([list, risk])
list = Checklist([{title: "确认维护窗口", detail: "切换会造成 OMC 短暂中断。", critical: true}, {title: "两台节点状态正常", detail: "`xomc-ha-manager status` 显示 MASTER / BACKUP。", critical: true}, {title: "数据库复制无延迟"}, {title: "备份配置已导出"}], "切换前检查")
risk = Callout("出现双主时立即停止演练并联系支持。", "warning")
</a2ui>
```

### Calculating or estimating

「这个站能覆盖多远」— a known formula with the user's numbers: Calculator. Inputs default to the user's values, the main result is primary, and a sweep shows the key trade-off.

```
<a2ui>
surface("coverage-calc")
root = Card(calc)
calc = Calculator([{key: "ptx", label: "发射功率", value: 43, unit: "dBm", min: 20, max: 49, step: 1}, {key: "gain", label: "天线增益", value: 15, unit: "dBi", min: 0, max: 21, step: 0.5}, {key: "sens", label: "接收灵敏度", value: -100, unit: "dBm", min: -125, max: -80, step: 1}, {key: "margin", label: "衰落+穿透余量", value: 20, unit: "dB", min: 0, max: 40, step: 1}, {key: "f", label: "频率", value: 3500, unit: "MHz", options: [{label: "900", value: 900}, {label: "1800", value: 1800}, {label: "3500", value: 3500}]}, {key: "n", label: "环境", value: 3.5, options: [{label: "郊区 n=3", value: 3}, {label: "城区 n=3.5", value: 3.5}, {label: "密集城区 n=4", value: 4}]}], [{key: "mapl", label: "最大允许路损", formula: "ptx + gain - sens - margin", unit: "dB", precision: 1}, {key: "d", label: "估算覆盖半径", formula: "10 ^ ((mapl - 32.45 - 20 * log10(f)) / (10 * n))", unit: "km", precision: 2, primary: true}], "单站覆盖估算", "对数距离路损模型：PL = 32.45 + 20·log10(f MHz) + 10·n·log10(d km)，n 为路损指数。未计地形、建筑遮挡和上行受限，用于方案初估，需以现场测试校准。", {input: "margin", output: "d"})
</a2ui>
```

### Parallel ideas

「6G 对生活有什么影响」— points that are not a sequence: Highlights with icons.

```
<a2ui>
surface("6g-impact")
root = Card(tiles)
tiles = Highlights([{icon: "brain", title: "AI 原生网络", detail: "网络自己调度和修复。"}, {icon: "satellite", title: "空天地一体", detail: "海上、山区也有连接。"}, {icon: "eye", title: "通信感知融合", detail: "基站顺带感知位置和动作。"}, {icon: "stethoscope", title: "远程医疗", detail: "毫秒级时延支持远程操作。"}], 2)
</a2ui>
```

### Numbers over time or by category

「上个月网络质量怎么样」— real series data: Metric tiles with trend, then a Chart.

```
<a2ui>
surface("kpi-month")
$/trend = [{label: "第1周", 掉话率: 0.42, 切换失败率: 1.1}, {label: "第2周", 掉话率: 0.38, 切换失败率: 0.9}, {label: "第3周", 掉话率: 0.51, 切换失败率: 1.4}, {label: "第4周", 掉话率: 0.33, 切换失败率: 0.8}]
root = Card(col)
col = Column([kpis, chart])
kpis = Row([k1, k2])
k1 = Metric("接通率", "99.2%", "+0.3%", "positive", trend=[98.6, 98.8, 98.7, 99.0, 99.2], weight=1)
k2 = Metric("平均时延", "38 ms", "+4 ms", "negative", weight=1)
chart = Chart("line", $/trend, "每周掉话率与切换失败率", "%")
</a2ui>
```

### One topic, several angles

「1G 到 6G 的发展和影响」— different aspects of one topic: Tabs, each tab in its own shape.

```
<a2ui>
surface("g-history")
root = Card(tabs)
tabs = Tabs([{title: "演进", child: "line"}, {title: "6G 影响", child: "impact"}])
line = Timeline([{title: "1G 模拟语音", time: "1980s"}, {title: "2G 数字语音与短信", time: "1990s"}, {title: "4G 移动互联网", time: "2010s"}, {title: "6G 智能连接", time: "2030 前后", status: "current"}])
impact = Highlights([{icon: "bot", title: "智能体随时在线"}, {icon: "globe", title: "全球无缝覆盖"}], 2)
</a2ui>
```

### A device and its specs

Specs of one product: a Figure when the knowledge base has its picture (the same path you would use in a Markdown image), then KeyValue.

```
<a2ui>
surface("nova-spec")
root = Card(col)
col = Column([photo, specs])
photo = Figure("/usr/local/agent-studio/data/knowledge-sets/Docs/Product-Document/Nova233/media/front.png", "Nova 233 前面板")
specs = KeyValue([{label: "频段", value: "B42 / B43"}, {label: "最大功率", value: "2 × 10 W"}, {label: "供电", value: "PoE++"}, {label: "防护", value: "IP67"}], 2)
</a2ui>
```

### The user decides the next step

When the next step needs the user's choice and no formula applies: a small form; the button drafts the follow-up request.

```
<a2ui>
surface("next-step")
$/form = {scene: ""}
root = Card(col)
col = Column([scene, go])
scene = ChoicePicker("部署场景", "mutuallyExclusive", [{label: "室内工厂", value: "室内工厂"}, {label: "室外园区", value: "室外园区"}], $/form/scene, "chips")
go = Button(Text("按这个场景出方案"), "primary", Event("plan", {scene: $/form/scene}, userMessage=formatString("按${/form/scene}场景给我一份部署方案")))
</a2ui>
```

## More examples

`references/a2ui-gallery.md` (next to this file) holds the ~40 example cards that ship with A2UI v1.0 — contact cards, flight status, music player, forms with validation, list templates, modals, dashboards — rewritten for this catalog. Search it when you want a technique you have not used before (e.g. `grep -n "Shows:.*list template" references/a2ui-gallery.md`); borrow techniques, not content.

## Writing rules

1. Start each block with `surface("<short-unique-id>")` and assign `root`. Each block is self-contained: set every value it binds and never update or delete a surface from an earlier reply.
2. Put data inline (`Table([...], [[...]])`) or in the data model (`$/rows = [...]` then `Table([...], $/rows)`); the data model reads better for longer lists and is required for bindings and templates. Quote map keys that are not plain identifiers — keys that start with a digit or contain spaces or symbols: `{label: "雅加达", "4G": 120}`.
3. In strings write `\n` for a line break; a backslash at the end of a line is not a line continuation.
4. Give every check a message in the user's language, e.g. `?required("请填写站点")`.
5. Media and links: https URLs, or knowledge-base / conversation file paths exactly as in a Markdown image. No other schemes.
6. Before answering, validate every block and fix every ERROR (it also catches values the renderer would reject). The validator prints DESIGN HINT lines about overused or mismatched forms: apply the ones that fit this content and validate again (do not mention this to the user):

   ```bash
   node <this skill's directory>/scripts/validate-a2ui.mjs - <<'A2UI'
   <a2ui>
   ...
   </a2ui>
   A2UI
   ```

## A2UI Express contract

Generated from @a2ui/agent 0.3.0 and @a2ui/web_core 0.17.0 for the full A2UI v1.0 basic catalog plus Agent Studio's components.

IMPORTANT: You MUST always surround the entire A2UI Express block with the literal sentinel tags `<a2ui>` and `</a2ui>` (always include both the opening and closing tags; do NOT wrap the tags in backticks or replace the opening tag with a markdown code fence such as ```a2ui).

The host compiler will compile your A2UI Express output into the correct JSON envelopes automatically.

## Grammar Rules

1. Component constructors can be assigned to variables or nested inline inside parent component arguments:
   header = ComponentA(prop1="val1")
   root = ComponentB([header, ComponentC("Click", action=Event("submit"))])

   Keyword arguments (`param=value`) and positional arguments with `_` placeholders are supported.

   Variable names MUST start with a letter or underscore, and only contain letters, digits, and underscores.

2. The interface tree must have a single entry point assigned to the reserved variable 'root'.

3. Primitives:
   - Strings: Quoted with `"` or `"""`. Support for `\n`, `\t`, `\\`, and `\"` escapes.
     Raw Strings: Prefaced by `r` (e.g., `r"..."` or `r"""..."""`), with no escape processing.
   - Numbers: write as integers or decimals, e.g., 42
   - Booleans: write true or false
   - Null values: write null
   - Dates & Times: Values for date-time inputs (e.g. in DateTimeInput) must strictly use RFC 3339 format with a timezone offset (e.g. "2026-03-14T00:00:00Z").

4. Lists: represent as arrays, e.g., [child1, child2].

5. Maps: represent as key-value blocks, e.g., {title: "Overview", child: contentCol}. Map keys are always literal strings (dynamic variable resolution is not supported for keys).

6. Data bindings: prefix absolute paths in the data model with '$', e.g., $/user/firstName.
   Prefix relative list scopes with '$', e.g., $firstName.
   A lone '$' represents an empty relative path which resolves to the root of the current context (e.g. inside a template, representing the entire item itself).

7. Logic and validation: prefix client check rules with '?', e.g., ?required or ?regex("^[0-9]{5}$"). To specify a custom error message for validation failures, append it as an extra string argument, e.g. ?regex("^[0-9]{5}$", "Postal code must be 5 digits").

8. Action events: represent server-side actions using the Event helper, `Event(name, context?, userMessage=...)`:
   Event("save_deal", {rep: $/form/rep})
   Event("reply", userMessage="Replying now")
   Event("save_deal", {rep: $/form/rep}, userMessage=$/form/summary)
   The context map is optional. Pass `userMessage=` as a keyword argument (a string, `$path` binding, or function call) to set the message shown on the user's behalf when the event fires.

9. Nested functions: call client functions directly using catalog signatures, for example myFunction("value").

10. Data model population: Assign a value directly to an absolute data path (e.g. $/path/to/key = "value") to populate or initialize values inside the shared dataModel. The value can be a primitive, array, or map.

11. Dynamic list templates: If a component expects a template child list, represent it using the _template helper:
    _template($/path/to/list, itemTemplate)
    And define the template component variable on another line, utilizing relative path references prefixed with $:
    itemTemplate = Image($url)

12. To delete a user interface surface, output the standalone `deleteSurface(surfaceId)` command (no variable assignment):
    deleteSurface("dashboard-surface-1")

13. Static properties: Arguments annotated with '(static)' in the signatures below MUST be defined as literal values or arrays inline. You CANNOT use a dynamic data binding path (prefixed by $) for these arguments.

14. Required actions: Parameters named 'action' (or annotated in component signatures) are strictly required. You must pass a valid Event (e.g. Event("click")) or function call. If no specific action is described in the user request, you must provide a dummy click event like Event("click") instead of passing null or omitting the parameter.

15. Surface targeting: Output `surface(surfaceId)` to specify or target a user interface surface:
    surface("dashboard-surface-1")
    root = Card(...)

## System Functions

These functions are defined by the A2UI protocol, not by a catalog. Call them by their `@` name, like any function, and never add a `catalogId` to them:
• @index(offset?)
  - Description: Returns the 0-based index of the current item when rendering a dynamic list from a template. This function MUST ONLY be available when evaluating template items within a list context.
  - offset: Optional. An offset to add to the 0-based index (e.g., 1 for 1-based indexing). Defaults to 0.

## Positional Component Signatures

Use these exact positional signatures to instantiate components. Do not output property keys. `weight` (optional, static) is the flex-grow share of a direct child of a Row or Column, e.g. `weight=1` on each item to split a Row evenly:
• AudioPlayer(url, description?, weight? (static))
  - url: An audio file (https URL or knowledge-base / conversation path).
  - description: Optional title or summary of the audio.
• Badge(text, tone? (static), weight? (static))
  - text: Short status or tag text.
  - tone: Colour role: success, warning, danger for status; info or brand to highlight; neutral for plain tags. Must be one of: 'neutral', 'info', 'success', 'warning', 'danger', 'brand'
• Button(child (static), variant? (static), action (static), weight? (static), checks? (static))
  - child: The ID of the child component. Use a 'Text' component for a labeled button. Only use an 'Icon' if the requirements explicitly ask for an icon-only button.
  - variant: A hint for the button style. If omitted, a default button style is used. 'primary' indicates this is the main call-to-action button. 'borderless' means the button has no visual border or background, making its child content appear like a clickable link. Must be one of: 'default', 'primary', 'borderless'
• Calculator(inputs, outputs, title?, note?, sweep?, weight? (static))
  - inputs: Parameters the user can change, in display order: [{key, label, value, unit?, min?, max?, step?, options?: [{label, value}]}]. `key` is a short identifier (letters, digits, _) used in formulas; `value` is the default (use the user's numbers). With min and max the input is a slider; with options it is a segmented choice.
  - outputs: Results recomputed live in the browser: [{key, label, formula, unit?, precision?, primary?, hint?}]. `formula` uses input keys and earlier output keys, numbers, + - * / ^ %, comparisons, and the functions abs sqrt cbrt exp ln log log10 log2 pow min max floor ceil round(x, digits) clamp sin cos tan atan (degrees) db undb dbm2mw mw2dbm if(cond, a, b). Mark the main result `primary: true`.
  - title: Optional heading naming what is calculated.
  - note: Method and assumptions in Markdown: the model or standard the formulas follow and what they leave out.
  - sweep: Optional chart of one output across one input's range: {input, output, from?, to?, points?}; from/to default to the input's min/max.
• Callout(text, tone? (static), title?, weight? (static))
  - text: The message, in Markdown.
  - tone: info for notes, success for confirmations, warning for risks or caveats, danger for errors or must-not-do, brand for a key takeaway. Must be one of: 'neutral', 'info', 'success', 'warning', 'danger', 'brand'
  - title: Optional bold heading.
• Card(child (static), weight? (static))
  - child: The ID of the single child component to be rendered inside the card. To display multiple elements, you MUST wrap them in a layout component (like Column or Row) and pass that container's ID here. Do NOT pass multiple IDs or a non-existent ID.
• Chart(type (static), data, title?, unit?, weight? (static))
  - type: bar: vertical bars to compare categories; hbar: horizontal bars for rankings or long labels; line / area: change over an ordered x axis such as time; pie / donut: parts of one whole (at most 6 slices). Must be one of: 'bar', 'hbar', 'line', 'area', 'pie', 'donut'
  - data: Array of objects. `label` is the category or x value and every other numeric key is one series, for example [{label: "1月", 收入: 12, 成本: 8}, {label: "2月", 收入: 15, 成本: 9}]. At most 4 series and 24 points; pie and donut use the first series only.
  - title: Optional chart title naming what is measured.
  - unit: Optional unit appended to values, such as "%", "ms" or "万元".
• CheckBox(label, value, weight? (static), checks? (static))
  - label: The text to display next to the checkbox.
  - value: The current state of the checkbox (true for checked, false for unchecked).
• Checklist(items, title?, weight? (static))
  - items: Items the user works through and ticks off: [{title, detail?, critical?}]. `critical: true` marks a must-pass item. `detail` may use inline Markdown (commands in `code`).
  - title: Optional heading, such as "切换前检查".
• ChoicePicker(label?, variant? (static), options (static), value, displayStyle? (static), filterable? (static), weight? (static), checks? (static))
  - Description: A component that allows selecting one or more options from a list.
  - label: The label for the group of options.
  - variant: A hint for how the choice picker should be displayed and behave. Must be one of: 'multipleSelection', 'mutuallyExclusive'
  - options: The list of available options to choose from.
    List of maps keys:
    * label - The text to display for this option.
    * value - The stable value associated with this option.
  - value: The list of currently selected values. This should be bound to a string array in the data model.
  - displayStyle: The display style of the component. Must be one of: 'checkbox', 'chips'
  - filterable: If true, displays a search input to filter the options.
• CodeBlock(code, language?, title?, weight? (static))
  - code: The code, command or configuration text.
  - language: Optional language label, such as "bash" or "json".
  - title: Optional caption above the code.
• Collapsible(title, child (static), open?, weight? (static))
  - title: The always-visible summary line.
  - child: The content shown when expanded.
  - open: Start expanded; defaults to false.
• Column(children, justify? (static), align? (static), weight? (static))
  - Description: A layout component that arranges its children vertically. To create a grid layout, nest Rows within this Column.
  - children: Defines the children. Use an array of strings for a fixed set of children, or a template object to generate children from a data list. Children cannot be defined inline, they must be referred to by ID.
  - justify: Defines the arrangement of children along the main axis (vertically). Use 'spaceBetween' to push items to the edges (e.g. header at top, footer at bottom), or 'start'/'end'/'center' to pack them together. Must be one of: 'start', 'center', 'end', 'spaceBetween', 'spaceAround', 'spaceEvenly', 'stretch'
  - align: Defines the alignment of children along the cross axis (horizontally). This is similar to the CSS 'align-items' property. Must be one of: 'center', 'end', 'start', 'stretch'
• Compare(items, recommend?, title?, weight? (static))
  - items: 2–4 options side by side: [{name, tag?, summary?, specs?: [{label, value}], pros?: [string], cons?: [string]}]. Give every item the same spec labels in the same order so rows line up; values may use inline Markdown.
  - recommend: Optional: the `name` of the recommended option; it is highlighted.
  - title: Optional heading for the comparison.
• DateTimeInput(value, enableDate? (static), enableTime? (static), min?, max?, label?, weight? (static), checks? (static))
  - value: The selected date and/or time value in ISO 8601 format. If not yet set, initialize with an empty string.
  - enableDate: If true, allows the user to select a date.
  - enableTime: If true, allows the user to select a time.
  - min: The minimum allowed date/time in ISO 8601 format.
  - max: The maximum allowed date/time in ISO 8601 format.
  - label: The text label for the input field.
• Diagnosis(items, title?, weight? (static))
  - items: Possible causes, most likely first: [{cause, likelihood: high|medium|low, check?, fix?}]. `check` says how to confirm it and `fix` what to do; both may use Markdown. The user expands each cause.
  - title: Optional heading, such as the symptom being diagnosed.
• Divider(axis? (static), weight? (static))
  - axis: The orientation of the divider. Must be one of: 'horizontal', 'vertical'
• Figure(src, caption?, weight? (static))
  - src: An image: a path from the knowledge base or this conversation's files (exactly as in a Markdown image) or an https URL.
  - caption: Short caption saying what the image shows; the user can click the image to enlarge it.
• Highlights(items, columns? (static), weight? (static))
  - items: 2–9 parallel points shown as icon tiles: [{title, detail?, icon?, tone?}]. Use for key ideas, features, impacts or principles that are not a sequence. `icon` is any name from the Icon list.
  - columns: Tiles per row on a wide screen: 1, 2 or 3; defaults to 2 (3 for short tiles).
• Icon(name, tone? (static), size? (static), weight? (static))
  - name: The icon: one of radio-tower, antenna, wifi, signal, satellite, bluetooth, server, cpu, hard-drive, network, router, cable, plug, power, zap, battery, monitor, tv, smartphone, laptop, headphones, mic, camera, video, image, music, printer, database, cloud, box, boxes, package, workflow, git-branch, code, terminal, bug, settings, cog, wrench, ruler, calculator, gauge, activity, thermometer, clock, timer, hourglass, history, calendar, globe, map, map-pin, house, building, factory, store, landmark, user, users, circle-user, headset, message, mail, phone, send, share, bell, bell-off, handshake, smile, frown, thumbs-up, thumbs-down, dollar, coins, wallet, credit-card, receipt, percent, piggy-bank, cart, tag, gift, scale, chart, trending-up, trending-down, target, flag, award, medal, trophy, book, bookmark, graduation-cap, file, folder, clipboard, paperclip, lightbulb, brain, bot, sparkles, eye, eye-off, search, filter, list, grid, layers, shield, shield-check, lock, lock-open, key, check, circle-check, circle-x, x, alert, info, help, plus, minus, pencil, trash, download, upload, refresh, external-link, link, arrow-left, arrow-right, arrow-up, arrow-down, menu, more-vertical, more-horizontal, star, star-half, star-off, heart, heart-off, play, pause, stop, rewind, fast-forward, skip-back, skip-forward, volume, volume-1, volume-2, volume-x, car, bus, train, plane, ship, bike, truck, rocket, stethoscope, coffee, utensils, bed, gamepad, leaf, sprout, mountain, waves, sun, moon, cloud-rain, snowflake, droplet, wind, flame, umbrella (A2UI's Material names such as accountCircle or locationOn work too); or {svgPath: "<24×24 SVG path data>"}; or a data binding.
    Map keys:
    * svgPath
  - tone: Colour role; inherit (the default) takes the surrounding text colour. Must be one of: 'neutral', 'info', 'success', 'warning', 'danger', 'brand', 'inherit'
  - size: Size in px; defaults to 18.
• Image(url, description?, fit? (static), variant? (static), weight? (static))
  - url: The image: an https URL, or a path from the knowledge base or this conversation's files (as in a Markdown image).
  - description: Accessibility text for the image.
  - fit: How the image fills its box (CSS object-fit). Must be one of: 'contain', 'cover', 'fill', 'none', 'scaleDown'
  - variant: icon 24 px; avatar a 40 px circle; smallFeature a 100 px thumbnail; mediumFeature (default) full width; largeFeature up to 400 px tall; header a 200 px banner. Must be one of: 'icon', 'avatar', 'smallFeature', 'mediumFeature', 'largeFeature', 'header'
• KeyValue(items, columns? (static), weight? (static))
  - items: Array of {label, value} pairs in display order; a value may use inline Markdown.
  - columns: 1 or 2: lay the pairs out in one or two columns; use 2 for many short pairs.
• List(children, direction? (static), align? (static), weight? (static))
  - children: Defines the children. Use an array of strings for a fixed set of children, or a template object to generate children from a data list.
  - direction: The direction in which the list items are laid out. Must be one of: 'vertical', 'horizontal'
  - align: Defines the alignment of children along the cross axis. Must be one of: 'start', 'center', 'end', 'stretch'
• Metric(label, value, delta?, tone? (static), caption?, trend?, weight? (static))
  - label: What is measured.
  - value: The headline value with its unit, such as "98.6%" or "1.2 Gbps".
  - delta: Optional change or comparison, such as "+12% 环比".
  - tone: Whether the delta is good, bad or neutral for the user (higher latency is negative). Must be one of: 'positive', 'negative', 'neutral'
  - caption: Optional short context under the value.
  - trend: Optional array of 5–24 numbers, oldest first, drawn as a small trend line under the value. Only use real data.
• Modal(trigger (static), content (static), weight? (static))
  - trigger: The ID of the component that opens the modal when interacted with (e.g., a button).
  - content: The ID of the component to be displayed inside the modal.
• Progress(label, value, max?, tone? (static), caption?, weight? (static))
  - label: What is progressing or being measured.
  - value: Current value.
  - max: Value that fills the bar; defaults to 100.
  - tone: Bar colour role; brand by default. Must be one of: 'neutral', 'info', 'success', 'warning', 'danger', 'brand'
  - caption: Optional text shown on the right, such as "72 / 100"; defaults to the percentage.
• Row(children, justify? (static), align? (static), weight? (static))
  - Description: A layout component that arranges its children horizontally. To create a grid layout, nest Columns within this Row.
  - children: Defines the children. Use an array of strings for a fixed set of children, or a template object to generate children from a data list. Children cannot be defined inline, they must be referred to by ID.
  - justify: Defines the arrangement of children along the main axis (horizontally). Use 'spaceBetween' to push items to the edges, or 'start'/'end'/'center' to pack them together. Must be one of: 'center', 'end', 'spaceAround', 'spaceBetween', 'spaceEvenly', 'start', 'stretch'
  - align: Defines the alignment of children along the cross axis (vertically). This is similar to the CSS 'align-items' property, but uses camelCase values (e.g., 'start'). Must be one of: 'start', 'center', 'end', 'stretch'
• Slider(label?, min? (static), max (static), value, steps? (static), weight? (static), checks? (static))
  - label: The label for the slider.
  - min: The minimum value of the slider.
  - max: The maximum value of the slider.
  - value: The current value of the slider.
  - steps: The number of discrete divisions in the slider range. If specified, the slider will snap to discrete values.
• Summary(headline, detail?, tone? (static), tags?, weight? (static))
  - headline: The answer in one line, in inline Markdown: the verdict, recommendation or key result, such as "**可以**，最多直连 4 台 RRU".
  - detail: Optional one or two sentences of context or the main condition.
  - tone: brand for a plain answer or recommendation; success for yes / healthy; warning for "yes, but" or partial; danger for no / not supported. Must be one of: 'neutral', 'info', 'success', 'warning', 'danger', 'brand'
  - tags: Optional short tags shown under the headline, such as the product, version or scope the answer applies to.
• Table(columns, rows, caption?, highlight?, weight? (static))
  - columns: Column headers.
  - rows: Rows as an array of arrays, each holding the cell values in column order (strings or numbers). A cell may use inline Markdown such as **bold**. Numeric cells are right-aligned.
  - caption: Optional note shown under the table, such as the data source or date.
  - highlight: Optional: the row whose first cell equals this text is emphasised, for example the recommended option.
• Tabs(tabs (static), weight? (static))
  - tabs: An array of objects, where each object defines a tab with a title and a child component.
    List of maps keys:
    * title - The tab title.
    * child - The ID of the child component.
• Text(text, variant? (static), weight? (static))
  - text: The text content to display. While simple Markdown formatting is supported (i.e. without HTML, images, or links), utilizing dedicated UI components is generally preferred for a richer and more structured presentation.
  - variant: A hint for the base text style. Must be one of: 'caption', 'body'
• TextField(label, value, placeholder?, variant? (static), weight? (static), checks? (static))
  - label: The text label for the input field.
  - value: The value of the text field.
  - placeholder: The placeholder text for the input field.
  - variant: The type of input field to display. Must be one of: 'longText', 'number', 'shortText', 'obscured'
• Timeline(items, weight? (static))
  - items: Array of steps or events in order: [{title, detail?, time?, status?}]. `status` is one of done, current, todo, warning, error; omit it for a plain chronology. `detail` may use Markdown.
• Video(url, posterUrl?, weight? (static))
  - url: A video file (https URL or knowledge-base / conversation path). A YouTube, Bilibili or other video page URL is shown as a link that opens in a new tab.
  - posterUrl: Optional image shown before the video plays.

## Positional Function Signatures

Use these exact positional signatures to instantiate check rules or logic functions:
• and(values)
  - Description: Performs a logical AND operation on a list of boolean values.
  - values: The list of boolean values to evaluate.
• email(value)
  - Description: Checks that the value is a valid email address.
• formatCurrency(value, currency, decimals?, grouping?)
  - Description: Formats a number as a currency string.
  - value: The monetary amount.
  - currency: The ISO 4217 currency code (e.g., 'USD', 'EUR').
  - decimals: Optional. The number of decimal places to show. Defaults to 0 or 2 depending on locale.
  - grouping: Optional. If true, uses locale-specific grouping separators (e.g. '1,000'). If false, returns raw digits (e.g. '1000'). Defaults to true.
• formatDate(value, format)
  - Description: Formats a timestamp into a string using a pattern.
  - value: The date to format.
  - format: A Unicode TR35 date pattern string.

Token Reference:
- Year: 'yy' (26), 'yyyy' (2026)
- Month: 'M' (1), 'MM' (01), 'MMM' (Jan), 'MMMM' (January)
- Day: 'd' (1), 'dd' (01), 'E' (Tue), 'EEEE' (Tuesday)
- Hour (12h): 'h' (1-12), 'hh' (01-12) - requires 'a' for AM/PM
- Hour (24h): 'H' (0-23), 'HH' (00-23) - Military Time
- Minute: 'mm' (00-59)
- Second: 'ss' (00-59)
- Period: 'a' (AM/PM)

Examples:
- 'MMM dd, yyyy' -> 'Jan 16, 2026'
- 'HH:mm' -> '14:30' (Military)
- 'h:mm a' -> '2:30 PM'
- 'EEEE, d MMMM' -> 'Friday, 16 January'
• formatNumber(value, decimals?, grouping?)
  - Description: Formats a number with the specified grouping and decimal precision.
  - value: The number to format.
  - decimals: Optional. The number of decimal places to show. Defaults to 0 or 2 depending on locale.
  - grouping: Optional. If true, uses locale-specific grouping separators (e.g. '1,000'). If false, returns raw digits (e.g. '1000'). Defaults to true.
• formatString(value)
  - Description: Performs string interpolation of data model values and other functions in the catalog functions list and returns the resulting string. The value string can contain interpolated expressions in the `${expression}` format. Supported expression types include: JSON Pointer paths to the data model (e.g., `${/absolute/path}` or `${relative/path}`), and renderer-side function calls (e.g., `${now()}`). Function arguments must be named (e.g., `${formatDate(value:${/currentDate}, format:'MM-dd')}`). To include a literal `${` sequence, escape it as `\${`.
• length(value, min?, max?)
  - Description: Checks string length constraints.
  - min: The minimum allowed length.
  - max: The maximum allowed length.
• not(value)
  - Description: Performs a logical NOT operation on a boolean value.
  - value: The boolean value to negate.
• numeric(value, min?, max?)
  - Description: Checks numeric range constraints.
  - min: The minimum allowed value.
  - max: The maximum allowed value.
• openUrl(url)
  - Description: Opens the specified URL in a browser or handler (requires user activation). This function has no return value.
  - url: The URL to open.
• or(values)
  - Description: Performs a logical OR operation on a list of boolean values.
  - values: The list of boolean values to evaluate.
• pluralize(value, zero?, one?, two?, few?, many?, other)
  - Description: Returns a localized string based on the Common Locale Data Repository (CLDR) plural category of the count (zero, one, two, few, many, other). Requires an 'other' fallback. For English, just use 'one' and 'other'.
  - value: The numeric value used to determine the plural category.
  - zero: String for the 'zero' category (e.g., 0 items).
  - one: String for the 'one' category (e.g., 1 item).
  - two: String for the 'two' category (used in Arabic, Welsh, etc.).
  - few: String for the 'few' category (e.g., small groups in Slavic languages).
  - many: String for the 'many' category (e.g., large groups in various languages).
  - other: The default/fallback string (used for general plural cases).
• regex(value, pattern)
  - Description: Checks that the value matches a regular expression string.
  - pattern: The regular expression to search for in the value. Uses the A2UI regex dialect: a portable subset of ECMAScript pattern syntax in Unicode mode with no flags. Matching is case-sensitive, '.' excludes line terminators, and '^' and '$' match only at the ends of the value. Backreferences, lookbehind, named groups and '\p{...}' are not allowed. Patterns longer than 256 code points or that could backtrack catastrophically are rejected.
• required(value)
  - Description: Checks that the value is not null, undefined, or empty.
  - value: The value to check.
