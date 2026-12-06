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
- **Text and marks** — `Text` (Markdown; variant `caption` for small grey plain text), `Icon` (180 icons, tone and size), `Badge`, `Callout`, `CodeBlock`.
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

## More examples

In `references/` next to this file (read them when useful; the steps above are enough to design):
- `a2ui-patterns.md` — complete answers of common shapes: a verdict with its figures, options compared, a fault diagnosed, checks, a live calculator, parallel ideas, a series, several angles, a spec sheet, a next-step form.
- `a2ui-gallery.md` — the ~40 example cards that ship with A2UI v1.0 (contact card, flight status, music player, validated forms, list templates, modals, dashboards) rewritten for this catalog. Search it for a technique you have not used (e.g. `grep -n "Shows:.*list template" references/a2ui-gallery.md`); borrow techniques, not content.
- `a2ui-contract.md` — the contract below with every property note.

## Writing rules

1. Start each block with `surface("<short-unique-id>")` and assign `root`. Each block is self-contained: set every value it binds and never update or delete a surface from an earlier reply.
2. Put data inline (`Table([...], [[...]])`) or in the data model (`$/rows = [...]` then `Table([...], $/rows)`); the data model reads better for longer lists and is required for bindings and templates. Quote map keys that are not plain identifiers — keys that start with a digit or contain spaces or symbols: `{label: "雅加达", "4G": 120}`.
3. In strings write `\n` for a line break; a backslash at the end of a line is not a line continuation. Markdown (links, bold, lists) renders only in body `Text`; the `caption` variant shows text as-is.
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

Generated from @a2ui/agent 0.3.0 and @a2ui/web_core 0.17.0 for the full A2UI v1.0 basic catalog plus Agent Studio's components (basic components' notes shortened; full text in references/a2ui-contract.md).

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
• Badge(text, tone? (static), weight? (static))
  - text: Short status or tag text.
  - tone: Colour role: success, warning, danger for status; info or brand to highlight; neutral for plain tags. Must be one of: 'neutral', 'info', 'success', 'warning', 'danger', 'brand'
• Button(child (static), variant? (static), action (static), weight? (static), checks? (static))
  - variant: 'default', 'primary', 'borderless'
• Calculator(inputs, outputs, title?, note?, sweep?, weight? (static))
  - inputs: Parameters the user can change, in display order: [{key, label, value, unit?, min?, max?, step?, options?: [{label, value}]}]. `key` is a short identifier (letters, digits, _) used in formulas; `value` is the default (use the user's numbers). With min and max the input is a slider; with options it is a segmented choice.
  - outputs: Results recomputed live in the browser: [{key, label, formula, unit?, precision?, primary?, hint?}]. `formula` uses input keys and earlier output keys, numbers, + - * / ^ %, comparisons, and the functions abs sqrt cbrt exp ln log log10 log2 pow min max floor ceil round(x, digits) clamp sin cos tan atan (degrees) db undb dbm2mw mw2dbm if(cond, a, b). Mark the main result `primary: true`.
  - note: Method and assumptions in Markdown: the model or standard the formulas follow and what they leave out.
  - sweep: Optional chart of one output across one input's range: {input, output, from?, to?, points?}; from/to default to the input's min/max.
• Callout(text, tone? (static), title?, weight? (static))
  - text: The message, in Markdown.
  - tone: info for notes, success for confirmations, warning for risks or caveats, danger for errors or must-not-do, brand for a key takeaway. Must be one of: 'neutral', 'info', 'success', 'warning', 'danger', 'brand'
• Card(child (static), weight? (static))
• Chart(type (static), data, title?, unit?, weight? (static))
  - type: bar: vertical bars to compare categories; hbar: horizontal bars for rankings or long labels; line / area: change over an ordered x axis such as time; pie / donut: parts of one whole (at most 6 slices). Must be one of: 'bar', 'hbar', 'line', 'area', 'pie', 'donut'
  - data: Array of objects. `label` is the category or x value and every other numeric key is one series, for example [{label: "1月", 收入: 12, 成本: 8}, {label: "2月", 收入: 15, 成本: 9}]. At most 4 series and 24 points; pie and donut use the first series only.
• CheckBox(label, value, weight? (static), checks? (static))
• Checklist(items, title?, weight? (static))
  - items: Items the user works through and ticks off: [{title, detail?, critical?}]. `critical: true` marks a must-pass item. `detail` may use inline Markdown (commands in `code`).
• ChoicePicker(label?, variant? (static), options (static), value, displayStyle? (static), filterable? (static), weight? (static), checks? (static))
  - variant: 'multipleSelection', 'mutuallyExclusive'
    List of maps keys:
    * label - The text to display for this option.
    * value - The stable value associated with this option.
  - displayStyle: 'checkbox', 'chips'
• CodeBlock(code, language?, title?, weight? (static))
  - code: The code, command or configuration text.
• Collapsible(title, child (static), open?, weight? (static))
  - title: The always-visible summary line.
  - child: The content shown when expanded.
  - open: Start expanded; defaults to false.
• Column(children, justify? (static), align? (static), weight? (static))
  - justify: 'start', 'center', 'end', 'spaceBetween', 'spaceAround', 'spaceEvenly', 'stretch'
  - align: 'center', 'end', 'start', 'stretch'
• Compare(items, recommend?, title?, weight? (static))
  - items: 2–4 options side by side: [{name, tag?, summary?, specs?: [{label, value}], pros?: [string], cons?: [string]}]. Give every item the same spec labels in the same order so rows line up; values may use inline Markdown.
  - recommend: Optional: the `name` of the recommended option; it is highlighted.
• DateTimeInput(value, enableDate? (static), enableTime? (static), min?, max?, label?, weight? (static), checks? (static))
• Diagnosis(items, title?, weight? (static))
  - items: Possible causes, most likely first: [{cause, likelihood: high|medium|low, check?, fix?}]. `check` says how to confirm it and `fix` what to do; both may use Markdown. The user expands each cause.
• Divider(axis? (static), weight? (static))
  - axis: 'horizontal', 'vertical'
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
  - direction: 'vertical', 'horizontal'
  - align: 'start', 'center', 'end', 'stretch'
• Metric(label, value, delta?, tone? (static), caption?, trend?, weight? (static))
  - label: What is measured.
  - value: The headline value with its unit, such as "98.6%" or "1.2 Gbps".
  - tone: Whether the delta is good, bad or neutral for the user (higher latency is negative). Must be one of: 'positive', 'negative', 'neutral'
  - trend: Optional array of 5–24 numbers, oldest first, drawn as a small trend line under the value. Only use real data.
• Modal(trigger (static), content (static), weight? (static))
• Progress(label, value, max?, tone? (static), caption?, weight? (static))
  - label: What is progressing or being measured.
  - value: Current value.
  - max: Value that fills the bar; defaults to 100.
  - tone: Bar colour role; brand by default. Must be one of: 'neutral', 'info', 'success', 'warning', 'danger', 'brand'
• Row(children, justify? (static), align? (static), weight? (static))
  - justify: 'center', 'end', 'spaceAround', 'spaceBetween', 'spaceEvenly', 'start', 'stretch'
  - align: 'start', 'center', 'end', 'stretch'
• Slider(label?, min? (static), max (static), value, steps? (static), weight? (static), checks? (static))
• Summary(headline, detail?, tone? (static), tags?, weight? (static))
  - headline: The answer in one line, in inline Markdown: the verdict, recommendation or key result, such as "**可以**，最多直连 4 台 RRU".
  - tone: brand for a plain answer or recommendation; success for yes / healthy; warning for "yes, but" or partial; danger for no / not supported. Must be one of: 'neutral', 'info', 'success', 'warning', 'danger', 'brand'
  - tags: Optional short tags shown under the headline, such as the product, version or scope the answer applies to.
• Table(columns, rows, caption?, highlight?, weight? (static))
  - columns: Column headers.
  - rows: Rows as an array of arrays, each holding the cell values in column order (strings or numbers). A cell may use inline Markdown such as **bold**. Numeric cells are right-aligned.
  - highlight: Optional: the row whose first cell equals this text is emphasised, for example the recommended option.
• Tabs(tabs (static), weight? (static))
    List of maps keys:
    * title - The tab title.
    * child - The ID of the child component.
• Text(text, variant? (static), weight? (static))
  - variant: 'caption', 'body'
• TextField(label, value, placeholder?, variant? (static), weight? (static), checks? (static))
  - variant: 'longText', 'number', 'shortText', 'obscured'
• Timeline(items, weight? (static))
  - items: Array of steps or events in order: [{title, detail?, time?, status?}]. `status` is one of done, current, todo, warning, error; omit it for a plain chronology. `detail` may use Markdown.
• Video(url, posterUrl?, weight? (static))
  - url: A video file (https URL or knowledge-base / conversation path). A YouTube, Bilibili or other video page URL is shown as a link that opens in a new tab.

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
