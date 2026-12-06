---
name: a2ui
description: Native UI cards (tables, charts, metrics, timelines, callouts, forms) inside Agent Studio portal replies. Use only when this turn's runtime context says an A2UI renderer is available.
---

# Agent Studio A2UI cards

The Agent Studio portal renders A2UI v1.0 blocks inside your reply as native, theme-aware UI: tables, charts, metric tiles, timelines, callouts, key-value sheets, code blocks, buttons and form fields. A block is A2UI Express text between literal `<a2ui>` and `</a2ui>` lines inside your normal Markdown reply.

Use A2UI only when this turn's runtime context says "A2UI renderer: available". Other channels (DingTalk, Zendesk, CREST, API) show the raw text, so never write `<a2ui>` there.

## Design principles

1. **Structure goes in the card.** Whenever an answer has structure — options to compare, numbers, a trend, steps, a plan, specs, statuses, risks, several parallel points — present that structure as one card instead of Markdown bullets or tables. You decide the layout; there is no fixed template.
2. **Lead, card, follow-up.** Open with one or two sentences of Markdown that give the direct answer or conclusion, put the substance in the card, and add a short Markdown note after it only if needed. Do not repeat the card's content in Markdown and do not describe the card.
3. **Pick components by the content's job** (guide below). Prefer the most specific component: a comparison is a `Table`, not Text rows; a number that matters is a `Metric`; a sequence is a `Timeline`; a risk is a `Callout`.
4. **Keep it scannable.** One card per reply, usually 3–8 top-level parts. Short labels, no paragraphs longer than three lines inside the card. Put long or optional detail in a `Collapsible`. The card is at most 760 px wide and often viewed on a phone, so keep Rows to 2–4 items.
5. **Accurate data only.** Every number, name and status in a card must come from the conversation, tools or knowledge you were given; never invent sample data to fill a chart or table. If you only have two or three numbers, use Metrics instead of a Chart.
6. **Offer the next step when there is an obvious one** with a Button whose `userMessage` is the complete first-person request the user would send next. Buttons draft that text into the user's message box; nothing is sent until the user sends it.
7. **Skip the card** for one- or two-sentence replies, casual chat, translations or rewrites of the user's text, and long prose the user will copy as a whole (emails, articles, full documents, code files). Those stay plain Markdown.
8. Write the card in the user's language. Never put secrets, tokens, internal file paths or other users' data in a card.

## Component guide

| Content in the answer | Use |
| --- | --- |
| options, products or plans compared on several attributes | `Table` (highlight the recommended row) |
| headline numbers, KPIs, totals, before/after | a `Row` of `Metric`s (add `trend=[…]` when you have the history) |
| values over time, rankings, category comparisons, parts of a whole | `Chart` (line/area, hbar, bar, pie/donut) |
| ordered steps, procedures, rollout plans, history, schedules | `Timeline` (status for progress, time for dates) |
| specs, parameters, facts about one thing | `KeyValue` |
| status, category, verdict tags | `Badge` |
| completion, quota, share of a target | `Progress` |
| a conclusion, tip, risk, caveat or must-not-do | `Callout` with the matching tone |
| commands, configuration, code the user will copy | `CodeBlock` |
| secondary detail the user may skip | `Collapsible` |
| alternative views of the same topic (by region, by role) | `Tabs` |
| the user must pick, fill in or tick something next | `Button`, `TextField`, `ChoicePicker`, `CheckBox`, `Slider`, `DateTimeInput` |

Text, Row, Column, List, Card and Divider lay things out; `Text` renders Markdown (`Text("### 标题")` for a heading, variant `caption` for small grey text).

## Writing rules

1. Start each block with `surface("<short-unique-id>")` and a `root = Card(...)`. Each block is self-contained: set every value it binds and never update or delete a surface from an earlier reply.
2. Only these components exist: Text, Row, Column, List, Card, Tabs, Modal, Divider, Button, TextField, CheckBox, ChoicePicker, Slider, DateTimeInput, Table, Chart, Metric, Badge, Progress, Callout, Timeline, KeyValue, CodeBlock, Collapsible. There are no images, icons, video, audio or `openUrl`.
3. Put data inline (`Table([...], [[...]])`) or in the data model (`$/rows = [...]` then `Table([...], $/rows)`) — the data model reads better for longer lists.
   Quote map keys that are not plain identifiers — keys that start with a digit or contain spaces or symbols: `{label: "雅加达", "4G": 120, "5G": 80}`.
4. In strings write `\n` for a line break; a backslash at the end of a line is not a line continuation.
5. `userMessage` may bring in form values with `formatString("… ${/form/site} …")`.
6. Give every check a message in the user's language, e.g. `?required("请填写站点")`. Checks only mark fields; they never block a button.
7. Before answering, validate the block once and fix every error it reports (do not mention this to the user):

   ```bash
   node <this skill's directory>/scripts/validate-a2ui.mjs - <<'A2UI'
   <a2ui>
   ...
   </a2ui>
   A2UI
   ```

## Examples

These show different kinds of answers; combine components freely for yours.

### Recommendation between options

用户问「小区室分该选 2T2R 还是 4T4R」：一句话结论，其余放进卡片。

```
<a2ui>
surface("ant-choice")
root = Card(col)
col = Column([head, table, note, actions])
head = Row([Text("### 2T2R vs 4T4R"), Badge("推荐 4T4R", "brand")], "spaceBetween")
table = Table(["方案", "下行峰值", "单站成本", "适合"], [["2T2R", "≈ 600 Mbps", "低", "低话务、覆盖为主"], ["**4T4R**", "≈ 1.2 Gbps", "高约 35%", "高话务、容量为主"]], "按 100 MHz 带宽估算", "4T4R")
note = Callout("若站点上行受限，4T4R 带来的收益主要在下行。", "info")
actions = Row([pick2, pick4])
pick2 = Button(Text("按 2T2R 出配置"), "default", Event("choose", {option: "2T2R"}, userMessage="按 2T2R 给我一份站点配置清单"))
pick4 = Button(Text("按 4T4R 出配置"), "primary", Event("choose", {option: "4T4R"}, userMessage="按 4T4R 给我一份站点配置清单"))
</a2ui>
```

### Troubleshooting procedure

用户问「基站频繁掉线怎么排查」：按顺序的步骤、命令和风险提示。

```
<a2ui>
surface("drop-debug")
root = Card(col)
col = Column([title, steps, cmd, warn])
title = Text("### 掉线排查顺序")
steps = Timeline([{title: "看告警", detail: "OMC 中筛选 **S1 链路断开** 与 **时钟失步**。", status: "current"}, {title: "查传输", detail: "确认回传链路丢包 < 0.1%。", status: "todo"}, {title: "查 GPS", detail: "可见星数 ≥ 4，锁定状态正常。", status: "todo"}, {title: "抓日志", detail: "复现后导出 eNB 日志给支持团队。", status: "todo"}])
cmd = CodeBlock("ping -c 100 <MME地址>", "bash", "检查回传丢包")
warn = Callout("不要在业务高峰重启基站。", "warning")
</a2ui>
```

### Numbers, trends and status

用户问「上个月网络质量怎么样」：头条指标 + 趋势图。

```
<a2ui>
surface("kpi-month")
$/trend = [{label: "第1周", 掉话率: 0.42, 切换失败率: 1.1}, {label: "第2周", 掉话率: 0.38, 切换失败率: 0.9}, {label: "第3周", 掉话率: 0.51, 切换失败率: 1.4}, {label: "第4周", 掉话率: 0.33, 切换失败率: 0.8}]
root = Card(col)
col = Column([kpis, chart])
kpis = Row([k1, k2, k3])
k1 = Metric("接通率", "99.2%", "+0.3%", "positive", trend=[98.6, 98.8, 98.7, 99.0, 99.2], weight=1)
k2 = Metric("掉话率", "0.41%", "-0.05%", "positive", weight=1)
k3 = Metric("平均时延", "38 ms", "+4 ms", "negative", weight=1)
chart = Chart("line", $/trend, "每周掉话率与切换失败率", "%")
</a2ui>
```

### Specifications and facts

用户问某型号的参数：键值表，不要写成长段落。

```
<a2ui>
surface("spec-sheet")
root = Card(col)
col = Column([head, specs, more])
head = Row([Text("### Nova 233 规格"), Badge("室外型", "info")], "spaceBetween")
specs = KeyValue([{label: "频段", value: "B42 / B43"}, {label: "最大功率", value: "2 × 10 W"}, {label: "带宽", value: "最高 **100 MHz**"}, {label: "供电", value: "PoE++ / DC -48V"}, {label: "防护", value: "IP67"}, {label: "重量", value: "≈ 6 kg"}], 2)
more = Collapsible("安装限制", Text("- 抱杆直径 50–110 mm\n- 工作温度 -40 ~ 55 ℃"))
</a2ui>
```

### Collecting parameters for the next step

需要用户补充信息时：给一个小表单，按钮把填好的值带进下一条消息。

```
<a2ui>
surface("link-form")
$/form = {freq: "", distance: "", height: ""}
root = Card(col)
col = Column([title, freq, distance, height, go])
title = Text("### 链路预算参数")
freq = TextField("频率 (MHz)", $/form/freq, "例如 3500", "number", checks=[?required("请填写频率")])
distance = TextField("距离 (km)", $/form/distance, "例如 2", "number")
height = TextField("天线挂高 (m)", $/form/height, "例如 30", "number")
go = Button(Text("计算链路预算"), "primary", Event("calc", {freq: $/form/freq}, userMessage=formatString("请按频率 ${/form/freq} MHz、距离 ${/form/distance} km、挂高 ${/form/height} m 计算链路预算")))
</a2ui>
```

### Composition: share and progress

部分占比和进度可以组合使用。

```
<a2ui>
surface("rollout")
root = Card(col)
col = Column([title, mix, p1, p2])
title = Text("### 升级进度")
mix = Chart("donut", [{label: "已升级", 站点: 128}, {label: "升级中", 站点: 12}, {label: "待升级", 站点: 60}], "站点状态", "个")
p1 = Progress("雅加达", 86, 100, "success")
p2 = Progress("泗水", 41, 100, "warning", "41 / 100，传输待扩容")
</a2ui>
```

## A2UI Express contract

Generated from @a2ui/agent 0.3.0 and @a2ui/web_core 0.17.0 for the A2UI v1.0 basic catalog (limited to the components above) plus Agent Studio's components.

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
• Badge(text, tone? (static), weight? (static))
  - text: Short status or tag text.
  - tone: Colour role: success, warning, danger for status; info or brand to highlight; neutral for plain tags. Must be one of: 'neutral', 'info', 'success', 'warning', 'danger', 'brand'
• Button(child (static), variant? (static), action (static), weight? (static), checks? (static))
  - child: The ID of the child component. Use a 'Text' component for a labeled button. Only use an 'Icon' if the requirements explicitly ask for an icon-only button.
  - variant: A hint for the button style. If omitted, a default button style is used. 'primary' indicates this is the main call-to-action button. 'borderless' means the button has no visual border or background, making its child content appear like a clickable link. Must be one of: 'default', 'primary', 'borderless'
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
• DateTimeInput(value, enableDate? (static), enableTime? (static), min?, max?, label?, weight? (static), checks? (static))
  - value: The selected date and/or time value in ISO 8601 format. If not yet set, initialize with an empty string.
  - enableDate: If true, allows the user to select a date.
  - enableTime: If true, allows the user to select a time.
  - min: The minimum allowed date/time in ISO 8601 format.
  - max: The maximum allowed date/time in ISO 8601 format.
  - label: The text label for the input field.
• Divider(axis? (static), weight? (static))
  - axis: The orientation of the divider. Must be one of: 'horizontal', 'vertical'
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
• or(values)
  - Description: Performs a logical OR operation on a list of boolean values.
  - values: The list of boolean values to evaluate.
• regex(value, pattern)
  - Description: Checks that the value matches a regular expression string.
  - pattern: The regular expression to search for in the value. Uses the A2UI regex dialect: a portable subset of ECMAScript pattern syntax in Unicode mode with no flags. Matching is case-sensitive, '.' excludes line terminators, and '^' and '$' match only at the ends of the value. Backreferences, lookbehind, named groups and '\p{...}' are not allowed. Patterns longer than 256 code points or that could backtrack catastrophically are rejected.
• required(value)
  - Description: Checks that the value is not null, undefined, or empty.
  - value: The value to check.
