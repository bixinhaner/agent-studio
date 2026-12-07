---
name: a2ui
description: Native UI inside Agent Studio portal replies — the whole A2UI v1.0 catalog (layout, text, icons, media, lists with templates, tabs, modals, inputs, buttons, data binding) plus Agent Studio's components (metrics, charts, tables, comparisons, diagnoses, checklists, calculators, timelines). Use only when this turn's runtime context says an A2UI renderer is available.
---

# Agent Studio A2UI

The Agent Studio portal renders A2UI v1.0 blocks inside your reply as native, theme-aware UI. A block is A2UI Express text between literal `<a2ui>` and `</a2ui>` lines inside your normal Markdown reply. Use it only when this turn's runtime context says "A2UI renderer: available"; other channels show the raw text.

## What matters

- **It is your design.** Nothing here prescribes a form. Any component can be the root, components nest freely, a reply may hold one block, several, or none. Use UI where it shows the answer better than Markdown would; plain Markdown is just as good for short answers, prose, emails, translations and documents.
- **The reader comes first.** What they asked should be the first thing they see; detail they may skip can wait one click away.
- **Real data only.** Every number, name, status, image and link comes from the conversation, tools or knowledge you were given. When you computed figures or produced files, the figures themselves belong in the reply, not only the download link.
- **Your words, in the user's language.** Every title, label, badge and status text is yours to write; components have no fixed wording to reuse.
- Never put secrets, tokens or other users' data in a block, and never mention A2UI, this skill or the validator to the user.

## Writing rules

1. Start each block with `surface("<short-unique-id>")` and assign `root`. Each block is self-contained: set every value it binds; never update a surface from an earlier reply.
2. Data goes inline (`Table([...], [[...]])`) or in the data model (`$/rows = [...]` then `Table([...], $/rows)`); bindings and templates need the data model. Quote map keys that are not plain identifiers: `{label: "雅加达", "4G": 120}`.
3. In strings write `\n` for a line break; a backslash at the end of a line is not a line continuation.
4. Inline Markdown (\*\*bold\*\*, [links](…), `code`) renders only in these properties: AudioPlayer: description; Calculator: outputs[].hint, note; Callout: text; Checklist: items[].title, items[].detail; Collapsible: title; Compare: items[].name, items[].summary, items[].specs[].value, items[].pros[], items[].cons[]; Diagnosis: items[].cause, items[].check, items[].fix; Figure: caption; Highlights: items[].title, items[].detail; KeyValue: items[].value; Metric: label, caption; Progress: label; Summary: headline, detail; Table: rows[][], caption; Text: text; Timeline: items[].title, items[].detail. Every other text shows as typed.
5. Media and links: https URLs, or knowledge-base / conversation file paths exactly as in a Markdown image.
6. An Event's `userMessage` is drafted into the user's message box (never sent automatically); `openUrl(url)` opens a page. A Button with neither only acts inside the card.
7. A block that does not render is shown to the reader as plain text. To check one before answering, run the validator; its DESIGN HINT lines are suggestions you may ignore:

   ```bash
   node <this skill's directory>/scripts/validate-a2ui.mjs - <<'A2UI'
   <a2ui>
   ...
   </a2ui>
   A2UI
   ```

`references/` holds optional inspiration — `a2ui-techniques.md` (binding, templates, dashboards, modals, media, formatting, forms, each worked), `a2ui-patterns.md` and `a2ui-gallery.md` (the example cards that ship with A2UI v1.0). You do not need them to write a block.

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

Positional signatures; `?` marks optional arguments, `(static)` ones take a literal, never a `$` binding. Every component also takes `weight=` (static), its share of a Row or Column. After the dash: allowed values; below: what each property does.

• AudioPlayer(url, description?)
  - url: An audio file (https URL or knowledge-base / conversation path).
  - description: Optional title or summary of the audio.
• Badge(text, tone? (static)) — tone: neutral|info|success|warning|danger|brand
  - text: Short status or tag text.
  - tone: Colour role: success, warning, danger for status; info or brand to highlight; neutral for plain tags.
• Button(child (static), variant? (static), action (static), checks? (static)) — variant: default|primary|borderless
  - child: The ID of the child component. Use a 'Text' component for a labeled button. Only use an 'Icon' if the requirements explicitly ask for an icon-only button.
  - variant: A hint for the button style. If omitted, a default button style is used. 'primary' indicates this is the main call-to-action button. 'borderless' means the button has no visual border or background, making its child content appear like a clickable link.
• Calculator(inputs, outputs, title?, note?, sweep?)
  - inputs: Parameters the user can change, in display order: [{key, label, value, unit?, min?, max?, step?, options?: [{label, value}]}]. `key` is a short identifier (letters, digits, _) used in formulas; `value` is the default (use the user's numbers). With min and max the input is a slider; with options it is a segmented choice.
  - outputs: Results recomputed live in the browser: [{key, label, formula, unit?, precision?, primary?, hint?}]. `formula` uses input keys and earlier output keys, numbers, + - * / ^ %, comparisons, and the functions abs sqrt cbrt exp ln log log10 log2 pow min max floor ceil round(x, digits) clamp sin cos tan atan (degrees) db undb dbm2mw mw2dbm if(cond, a, b). Mark the main result `primary: true`.
  - title: Optional heading naming what is calculated.
  - note: Method and assumptions in Markdown: the model or standard the formulas follow and what they leave out.
  - sweep: Optional chart of one output across one input's range: {input, output, from?, to?, points?}; from/to default to the input's min/max.
• Callout(text, tone? (static), title?) — tone: neutral|info|success|warning|danger|brand
  - text: The message, in Markdown.
  - tone: info for notes, success for confirmations, warning for risks or caveats, danger for errors or must-not-do, brand for a key takeaway.
  - title: Optional bold heading.
• Card(child (static))
  - child: The ID of the single child component to be rendered inside the card. To display multiple elements, you MUST wrap them in a layout component (like Column or Row) and pass that container's ID here. Do NOT pass multiple IDs or a non-existent ID.
• Chart(type (static), data, title?, unit?) — type: bar|hbar|line|area|pie|donut
  - type: bar: vertical bars to compare categories; hbar: horizontal bars for rankings or long labels; line / area: change over an ordered x axis such as time; pie / donut: parts of one whole (at most 6 slices).
  - data: Array of objects. `label` is the category or x value and every other numeric key is one series, for example [{label: "1月", 收入: 12, 成本: 8}, {label: "2月", 收入: 15, 成本: 9}]. At most 4 series and 24 points; pie and donut use the first series only.
  - title: Optional chart title naming what is measured.
  - unit: Optional unit appended to values, such as "%", "ms" or "万元".
• CheckBox(label, value, checks? (static))
  - label: The text to display next to the checkbox.
  - value: The current state of the checkbox (true for checked, false for unchecked).
• Checklist(items, title?)
  - items: Items the user works through and ticks off: [{title, detail?, critical?, tag?}]. `critical: true` marks a must-pass item; `tag` is a short label of your own shown beside the title instead. `detail` may use inline Markdown (commands in `code`).
  - title: Optional heading, such as "切换前检查".
• ChoicePicker(label?, variant? (static), options (static), value, displayStyle? (static), filterable? (static), checks? (static)) — variant: multipleSelection|mutuallyExclusive · options: [{label, value}] · displayStyle: checkbox|chips
  - label: The label for the group of options.
  - variant: A hint for how the choice picker should be displayed and behave.
  - options: The list of available options to choose from.
  - value: The list of currently selected values. This should be bound to a string array in the data model.
  - displayStyle: The display style of the component.
  - filterable: If true, displays a search input to filter the options.
• CodeBlock(code, language?, title?)
  - code: The code, command or configuration text.
  - language: Optional language label, such as "bash" or "json".
  - title: Optional caption above the code.
• Collapsible(title, child (static), open?)
  - title: The always-visible summary line.
  - child: The content shown when expanded.
  - open: Start expanded; defaults to false.
• Column(children, justify? (static), align? (static)) — justify: start|center|end|spaceBetween|spaceAround|spaceEvenly|stretch · align: center|end|start|stretch
  - children: Defines the children. Use an array of strings for a fixed set of children, or a template object to generate children from a data list. Children cannot be defined inline, they must be referred to by ID.
  - justify: Defines the arrangement of children along the main axis (vertically). Use 'spaceBetween' to push items to the edges (e.g. header at top, footer at bottom), or 'start'/'end'/'center' to pack them together.
  - align: Defines the alignment of children along the cross axis (horizontally). This is similar to the CSS 'align-items' property.
• Compare(items, recommend?, title?, recommendLabel?)
  - items: 2–4 options side by side: [{name, tag?, badge?, summary?, specs?: [{label, value}], pros?: [string], cons?: [string]}]. `badge` is a short label on the option's corner, in your words. Give every item the same spec labels in the same order so rows line up; values may use inline Markdown.
  - recommend: Optional: the `name` of the option to emphasise.
  - title: Optional heading for the comparison.
  - recommendLabel: Optional label on the emphasised option, in your words (for example why it is the pick); without it only an icon marks it.
• DateTimeInput(value, enableDate? (static), enableTime? (static), min?, max?, label?, checks? (static))
  - value: The selected date and/or time value in ISO 8601 format. If not yet set, initialize with an empty string.
  - enableDate: If true, allows the user to select a date.
  - enableTime: If true, allows the user to select a time.
  - min: The minimum allowed date/time in ISO 8601 format.
  - max: The maximum allowed date/time in ISO 8601 format.
  - label: The text label for the input field.
• Diagnosis(items, title?, checkLabel?, fixLabel?)
  - items: Possible causes, most likely first: [{cause, likelihood: high|medium|low, likelihoodLabel?, check?, fix?}]. `check` says how to confirm it and `fix` what to do; both may use Markdown. `likelihoodLabel` replaces the likelihood word shown. The user expands each cause.
  - title: Optional heading, such as the symptom being diagnosed.
  - checkLabel: Optional heading over each `check`, in your words.
  - fixLabel: Optional heading over each `fix`, in your words.
• Divider(axis? (static)) — axis: horizontal|vertical
  - axis: The orientation of the divider.
• Figure(src, caption?)
  - src: An image: a path from the knowledge base or this conversation's files (exactly as in a Markdown image) or an https URL.
  - caption: Short caption saying what the image shows; the user can click the image to enlarge it.
• Highlights(items, columns? (static))
  - items: 2–9 parallel points shown as icon tiles: [{title, detail?, icon?, tone?}]. Use for key ideas, features, impacts or principles that are not a sequence. `icon` is any name from the Icon list.
  - columns: Tiles per row on a wide screen: 1, 2 or 3; defaults to 2 (3 for short tiles).
• Icon(name, tone? (static), size? (static)) — tone: neutral|info|success|warning|danger|brand|inherit
  - name: The icon: one of radio-tower, antenna, wifi, signal, satellite, bluetooth, server, cpu, hard-drive, network, router, cable, plug, power, zap, battery, monitor, tv, smartphone, laptop, headphones, mic, camera, video, image, music, printer, database, cloud, box, boxes, package, workflow, git-branch, code, terminal, bug, settings, cog, wrench, ruler, calculator, gauge, activity, thermometer, clock, timer, hourglass, history, calendar, globe, map, map-pin, house, building, factory, store, landmark, user, users, circle-user, headset, message, mail, phone, send, share, bell, bell-off, handshake, smile, frown, thumbs-up, thumbs-down, dollar, coins, wallet, credit-card, receipt, percent, piggy-bank, cart, tag, gift, scale, chart, trending-up, trending-down, target, flag, award, medal, trophy, book, bookmark, graduation-cap, file, folder, clipboard, paperclip, lightbulb, brain, bot, sparkles, eye, eye-off, search, filter, list, grid, layers, shield, shield-check, lock, lock-open, key, check, circle-check, circle-x, x, alert, info, help, plus, minus, pencil, trash, download, upload, refresh, external-link, link, arrow-left, arrow-right, arrow-up, arrow-down, menu, more-vertical, more-horizontal, star, star-half, star-off, heart, heart-off, play, pause, stop, rewind, fast-forward, skip-back, skip-forward, volume, volume-1, volume-2, volume-x, car, bus, train, plane, ship, bike, truck, rocket, stethoscope, coffee, utensils, bed, gamepad, leaf, sprout, mountain, waves, sun, moon, cloud-rain, snowflake, droplet, wind, flame, umbrella (A2UI's Material names such as accountCircle or locationOn work too); or {svgPath: "<24×24 SVG path data>"}; or a data binding.
  - tone: Colour role; inherit (the default) takes the surrounding text colour.
  - size: Size in px; defaults to 18.
• Image(url, description?, fit? (static), variant? (static)) — fit: contain|cover|fill|none|scaleDown · variant: icon|avatar|smallFeature|mediumFeature|largeFeature|header
  - url: The image: an https URL, or a path from the knowledge base or this conversation's files (as in a Markdown image).
  - description: Accessibility text for the image.
  - fit: How the image fills its box (CSS object-fit).
  - variant: icon 24 px; avatar a 40 px circle; smallFeature a 100 px thumbnail; mediumFeature (default) full width; largeFeature up to 400 px tall; header a 200 px banner.
• KeyValue(items, columns? (static))
  - items: Array of {label, value} pairs in display order; a value may use inline Markdown.
  - columns: 1 or 2: lay the pairs out in one or two columns; use 2 for many short pairs.
• List(children, direction? (static), align? (static)) — direction: vertical|horizontal · align: start|center|end|stretch
  - children: Defines the children. Use an array of strings for a fixed set of children, or a template object to generate children from a data list.
  - direction: The direction in which the list items are laid out.
  - align: Defines the alignment of children along the cross axis.
• Metric(label, value, delta?, tone? (static), caption?, trend?) — tone: positive|negative|neutral
  - label: What is measured.
  - value: The headline value with its unit, such as "98.6%" or "1.2 Gbps".
  - delta: Optional change or comparison, such as "+12% 环比".
  - tone: Whether the delta is good, bad or neutral for the user (higher latency is negative).
  - caption: Optional short context under the value.
  - trend: Optional array of 5–24 numbers, oldest first, drawn as a small trend line under the value. Only use real data.
• Modal(trigger (static), content (static))
  - trigger: The ID of the component that opens the modal when interacted with (e.g., a button).
  - content: The ID of the component to be displayed inside the modal.
• Progress(label, value, max?, tone? (static), caption?) — tone: neutral|info|success|warning|danger|brand
  - label: What is progressing or being measured.
  - value: Current value.
  - max: Value that fills the bar; defaults to 100.
  - tone: Bar colour role; brand by default.
  - caption: Optional text shown on the right, such as "72 / 100"; defaults to the percentage.
• Row(children, justify? (static), align? (static)) — justify: center|end|spaceAround|spaceBetween|spaceEvenly|start|stretch · align: start|center|end|stretch
  - children: Defines the children. Use an array of strings for a fixed set of children, or a template object to generate children from a data list. Children cannot be defined inline, they must be referred to by ID.
  - justify: Defines the arrangement of children along the main axis (horizontally). Use 'spaceBetween' to push items to the edges, or 'start'/'end'/'center' to pack them together.
  - align: Defines the alignment of children along the cross axis (vertically). This is similar to the CSS 'align-items' property, but uses camelCase values (e.g., 'start').
• Slider(label?, min? (static), max (static), value, steps? (static), checks? (static))
  - label: The label for the slider.
  - min: The minimum value of the slider.
  - max: The maximum value of the slider.
  - value: The current value of the slider.
  - steps: The number of discrete divisions in the slider range. If specified, the slider will snap to discrete values.
• Summary(headline, detail?, tone? (static), tags?) — tone: neutral|info|success|warning|danger|brand
  - headline: The answer in one line, in inline Markdown: the verdict, recommendation or key result, such as "**可以**，最多直连 4 台 RRU".
  - detail: Optional one or two sentences of context or the main condition.
  - tone: brand for a plain answer or recommendation; success for yes / healthy; warning for "yes, but" or partial; danger for no / not supported.
  - tags: Optional short tags shown under the headline, such as the product, version or scope the answer applies to.
• Table(columns, rows, caption?, highlight?, highlightLabel?)
  - columns: Column headers.
  - rows: Rows as an array of arrays, each holding the cell values in column order (strings or numbers). A cell may use inline Markdown such as **bold**. Numeric cells are right-aligned.
  - caption: Optional note shown under the table, such as the data source or date.
  - highlight: Optional: the row whose first cell equals this text is emphasised.
  - highlightLabel: Optional short label on the emphasised row, in your own words (a pick, the best value, the current setting…); without it the row is only emphasised.
• Tabs(tabs (static)) — tabs: [{title, child}]
  - tabs: An array of objects, where each object defines a tab with a title and a child component.
• Text(text, variant? (static)) — variant: caption|body
  - text: The text content to display. While simple Markdown formatting is supported (i.e. without HTML, images, or links), utilizing dedicated UI components is generally preferred for a richer and more structured presentation.
  - variant: A hint for the base text style.
• TextField(label, value, placeholder?, variant? (static), checks? (static)) — variant: longText|number|shortText|obscured
  - label: The text label for the input field.
  - value: The value of the text field.
  - placeholder: The placeholder text for the input field.
  - variant: The type of input field to display.
• Timeline(items)
  - items: Array of steps or events in order: [{title, detail?, time?, status?, statusLabel?}]. `status` is one of done, current, todo, warning, error; omit it for a plain chronology. `statusLabel` replaces the status word shown. `detail` may use Markdown.
• Video(url, posterUrl?)
  - url: A video file (https URL or knowledge-base / conversation path). A YouTube, Bilibili or other video page URL is shown as a link that opens in a new tab.
  - posterUrl: Optional image shown before the video plays.

## Functions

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
