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

- **Live values through the data model.** An input writes to a data path (`$/plan/users`); every component that reads that path — Text, Metric, Progress, Badge, Chart data — updates as the user drags or types, with no round trip. `formatString("…${/path}…")` puts live values into text; functions nest inside it with named arguments. Bindings do not do arithmetic: for derived numbers use a Calculator.
- **Repeating a template over data.** `_template($/items, tpl)` as the children of a List, Row or Column renders `tpl` once per item; inside the template, `$name` reads the item's field (relative path) and `@index()` its position. Good for sites, products, people, steps — anything with several items of the same shape. A horizontal List wraps into a grid of equal cards.
- **Dashboards: cards side by side.** The root can be any component. A Row of Cards with `weight` gives a dashboard whose panels share the width (they stack on a phone); a Column of Cards gives separate panels; a Card inside a Card becomes a tinted block. `Divider()` separates parts (`Divider("vertical")` inside a Row).
- **Detail on demand.** Keep the surface short and put depth one click away: `Modal(trigger, content)` opens any component tree in a dialog from a Button; `Collapsible` expands in place; `Tabs` switch between views. A Button whose Event has no context and no userMessage only acts inside the card.
- **Pictures, video, sound and icons.** `Image` (variants icon, avatar, smallFeature, mediumFeature, largeFeature, header), `Figure` (an image with caption and zoom), `Video` and `AudioPlayer` take an https URL or a knowledge-base / conversation file path. A YouTube or Bilibili page shows as a play link. `Icon` goes anywhere: beside a title in a Row, inside a Button, in a template.
- **Formatting values.** `formatNumber(value, decimals?, grouping?)`, `formatCurrency(value, currency, decimals?)`, `formatDate(value, format)` and `pluralize` work on literals and bindings, alone or inside `formatString`. Dates are RFC 3339 strings.
- **Inputs, checks and actions.** Inputs bind to the data model; checks (`?required`, `?email`, `?regex`, `?numeric`, `?length`, combined with `and` / `or` / `not`) mark fields, and checks on a Button disable it until they pass. An Event's `userMessage` is drafted into the message box for the user to send (`formatString` brings in the form values); `openUrl("https://…")` opens a page in a new tab.

## Looking things up

The component index below gives every signature. For the components you pick, get their property notes, how their text renders and worked examples with:

```bash
node <this skill's directory>/scripts/validate-a2ui.mjs --describe Calculator List Modal
```

`references/` next to this file holds the same material as documents: `a2ui-techniques.md` (the techniques above, worked), `a2ui-patterns.md` (complete answers of common shapes), `a2ui-gallery.md` (the ~40 example cards that ship with A2UI v1.0, rewritten for this catalog; each lists the techniques it shows) and `a2ui-contract.md` (every property note).

## Writing rules

1. Start each block with `surface("<short-unique-id>")` and assign `root`. Each block is self-contained: set every value it binds and never update or delete a surface from an earlier reply.
2. Put data inline (`Table([...], [[...]])`) or in the data model (`$/rows = [...]` then `Table([...], $/rows)`); the data model reads better for longer lists and is required for bindings and templates. Quote map keys that are not plain identifiers — keys that start with a digit or contain spaces or symbols: `{label: "雅加达", "4G": 120}`.
3. In strings write `\n` for a line break; a backslash at the end of a line is not a line continuation.
4. Inline Markdown (**bold**, [links](…), `code`) renders only in these properties: AudioPlayer: description; Calculator: outputs[].hint, note; Callout: text; Checklist: items[].title, items[].detail; Collapsible: title; Compare: items[].name, items[].summary, items[].specs[].value, items[].pros[], items[].cons[]; Diagnosis: items[].cause, items[].check, items[].fix; Figure: caption; Highlights: items[].title, items[].detail; KeyValue: items[].value; Metric: label, caption; Progress: label; Summary: headline, detail; Table: rows[][], caption; Text: text; Timeline: items[].title, items[].detail. Every other text — titles, labels, units, tags, tab titles, `Text` caption — shows as typed, so keep Markdown out of it.
5. Give every check a message in the user's language, e.g. `?required("请填写站点")`.
6. Media and links: https URLs, or knowledge-base / conversation file paths exactly as in a Markdown image. No other schemes.
7. Before answering, validate every block and fix every ERROR (it also catches values the renderer would reject). The validator prints DESIGN HINT lines about overused or mismatched forms: apply the ones that fit this content and validate again (do not mention this to the user):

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

## Components

Positional signatures; `?` marks optional arguments, `(static)` ones take a literal, never a `$` binding. Every component also takes `weight=` (static), its share of a Row or Column. After the dash: allowed values and data shapes.

• AudioPlayer(url, description?)
• Badge(text, tone? (static)) — tone: neutral|info|success|warning|danger|brand
• Button(child (static), variant? (static), action (static), checks? (static)) — variant: default|primary|borderless
• Calculator(inputs, outputs, title?, note?, sweep?) — inputs: [{key, label, value, unit?, min?, max?, step?, options?: [{label, value}]}] · outputs: [{key, label, formula, unit?, precision?, primary?, hint?}] · sweep: {input, output, from?, to?, points?}
• Callout(text, tone? (static), title?) — tone: neutral|info|success|warning|danger|brand
• Card(child (static))
• Chart(type (static), data, title?, unit?) — type: bar|hbar|line|area|pie|donut · data: [{label: "1月", 收入: 12, 成本: 8}, {label: "2月", 收入: 15, 成本: 9}]
• CheckBox(label, value, checks? (static))
• Checklist(items, title?) — items: [{title, detail?, critical?}]
• ChoicePicker(label?, variant? (static), options (static), value, displayStyle? (static), filterable? (static), checks? (static)) — variant: multipleSelection|mutuallyExclusive · options: [{label, value}] · displayStyle: checkbox|chips
• CodeBlock(code, language?, title?)
• Collapsible(title, child (static), open?)
• Column(children, justify? (static), align? (static)) — justify: start|center|end|spaceBetween|spaceAround|spaceEvenly|stretch · align: center|end|start|stretch
• Compare(items, recommend?, title?) — items: [{name, tag?, summary?, specs?: [{label, value}], pros?: [string], cons?: [string]}]
• DateTimeInput(value, enableDate? (static), enableTime? (static), min?, max?, label?, checks? (static))
• Diagnosis(items, title?) — items: [{cause, likelihood: high|medium|low, check?, fix?}]
• Divider(axis? (static)) — axis: horizontal|vertical
• Figure(src, caption?)
• Highlights(items, columns? (static)) — items: [{title, detail?, icon?, tone?}]
• Icon(name, tone? (static), size? (static)) — name: {svgPath: "<24×24 SVG path data>"} · tone: neutral|info|success|warning|danger|brand|inherit
• Image(url, description?, fit? (static), variant? (static)) — fit: contain|cover|fill|none|scaleDown · variant: icon|avatar|smallFeature|mediumFeature|largeFeature|header
• KeyValue(items, columns? (static)) — items: {label, value}
• List(children, direction? (static), align? (static)) — direction: vertical|horizontal · align: start|center|end|stretch
• Metric(label, value, delta?, tone? (static), caption?, trend?) — tone: positive|negative|neutral
• Modal(trigger (static), content (static))
• Progress(label, value, max?, tone? (static), caption?) — tone: neutral|info|success|warning|danger|brand
• Row(children, justify? (static), align? (static)) — justify: center|end|spaceAround|spaceBetween|spaceEvenly|start|stretch · align: start|center|end|stretch
• Slider(label?, min? (static), max (static), value, steps? (static), checks? (static))
• Summary(headline, detail?, tone? (static), tags?) — tone: neutral|info|success|warning|danger|brand
• Table(columns, rows, caption?, highlight?)
• Tabs(tabs (static)) — tabs: [{title, child}]
• Text(text, variant? (static)) — variant: caption|body
• TextField(label, value, placeholder?, variant? (static), checks? (static)) — variant: longText|number|shortText|obscured
• Timeline(items) — items: [{title, detail?, time?, status?}]
• Video(url, posterUrl?)

## Functions

• and(values)
• email(value)
• formatCurrency(value, currency, decimals?, grouping?)
• formatDate(value, format)
• formatNumber(value, decimals?, grouping?)
• formatString(value)
• length(value, min?, max?)
• not(value)
• numeric(value, min?, max?)
• openUrl(url)
• or(values)
• pluralize(value, zero?, one?, two?, few?, many?, other)
• regex(value, pattern)
• required(value)
