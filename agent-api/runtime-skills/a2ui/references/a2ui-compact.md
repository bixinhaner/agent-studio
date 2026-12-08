A2UI Express, compact reference. A block is the text between literal `<a2ui>` and `</a2ui>` lines in your Markdown answer (not inside a code fence).

Syntax
- Start with `surface("short-unique-id")`, assign components to variables, and set `root`; components also nest inline: `root = Card(Column([Text("…"), Table(["A", "B"], [["1", "2"]])]))`.
- Arguments are positional or keyword (`title="…"`), `_` skips a positional one. Strings "…" (`\n` breaks a line) or raw r"""…"""; numbers; true/false; null; lists [a, b]; maps {key: value} — quote keys that are not plain identifiers: {label: "雅加达", "4G": 120}.
- Data model: `$/rows = [...]` sets a value, `$/rows` binds to it; `_template($/items, item)` repeats `item` per element, which reads its fields as `$field` and itself as `$`. `(static)` arguments take literals only.
- `Event("name", {key: $/path}, userMessage="…")` drafts a message into the user's box (never sent automatically); `openUrl("https://…")` opens a page. Input checks: `checks=[?required, ?regex("^[0-9]+$", "message")]`.
- Each block is self-contained: set every value it binds; a block cannot update one from an earlier reply.
- Inline Markdown (**bold**, [links](…), `code`) renders only in: AudioPlayer: description; Calculator: outputs[].hint, note; Callout: text; Checklist: items[].title, items[].detail; Collapsible: title; Compare: items[].name, items[].summary, items[].specs[].value, items[].pros[], items[].cons[]; Diagnosis: items[].cause, items[].check, items[].fix; Figure: caption; Highlights: items[].title, items[].detail; KeyValue: items[].value; Metric: label, caption; Progress: label; Summary: headline, detail; Table: rows[][], caption; Text: text; Timeline: items[].title, items[].detail. Other text shows as typed.
- Media and links: https URLs, or knowledge-base / conversation file paths exactly as in a Markdown image.
- Real data only; every label, badge and status is your own words in the user's language.

Components (signature — allowed values · data shapes; every component also takes weight= in a Row or Column)
• AudioPlayer(url, description?)
• Badge(text, tone? (static)) — tone: neutral|info|success|warning|danger|brand
• Button(child (static), variant? (static), action (static), checks? (static)) — variant: default|primary|borderless
• Calculator(inputs, outputs, title?, note?, sweep?) — inputs: [{key, label, value, unit?, min?, max?, step?, options?: [{label, value}]}] · outputs: [{key, label, formula, unit?, precision?, primary?, hint?}] · sweep: {input, output, from?, to?, points?}
• Callout(text, tone? (static), title?) — tone: neutral|info|success|warning|danger|brand
• Card(child (static))
• Chart(type (static), data, title?, unit?) — type: bar|hbar|line|area|pie|donut · data: [{label: "1月", 收入: 12, 成本: 8}, {label: "2月", 收入: 15, 成本: 9}]
• CheckBox(label, value, checks? (static))
• Checklist(items, title?) — items: [{title, detail?, critical?, tag?}]
• ChoicePicker(label?, variant? (static), options (static), value, displayStyle? (static), filterable? (static), checks? (static)) — variant: multipleSelection|mutuallyExclusive · options: [{label, value}] · displayStyle: checkbox|chips
• CodeBlock(code, language?, title?)
• Collapsible(title, child (static), open?)
• Column(children, justify? (static), align? (static)) — justify: start|center|end|spaceBetween|spaceAround|spaceEvenly|stretch · align: center|end|start|stretch
• Compare(items, recommend?, title?, recommendLabel?) — items: [{name, tag?, badge?, summary?, specs?: [{label, value}], pros?: [string], cons?: [string]}]
• DateTimeInput(value, enableDate? (static), enableTime? (static), min?, max?, label?, checks? (static))
• Diagnosis(items, title?, checkLabel?, fixLabel?) — items: [{cause, likelihood: high|medium|low, likelihoodLabel?, check?, fix?}]
• Divider(axis? (static)) — axis: horizontal|vertical
• Figure(src, caption?)
• Highlights(items, columns? (static)) — items: [{title, detail?, icon?, tone?}]
• Icon(name, tone? (static), size? (static)) — tone: neutral|info|success|warning|danger|brand|inherit · name: radio-tower|antenna|wifi|signal|satellite|bluetooth|server|cpu|hard-drive|network|router|cable|plug|power|zap|battery|monitor|tv|smartphone|laptop|headphones|mic|camera|video|image|music|printer|database|cloud|box|boxes|package|workflow|git-branch|code|terminal|bug|settings|cog|wrench|ruler|calculator|gauge|activity|thermometer|clock|timer|hourglass|history|calendar|globe|map|map-pin|house|building|factory|store|landmark|user|users|circle-user|headset|message|mail|phone|send|share|bell|bell-off|handshake|smile|frown|thumbs-up|thumbs-down|dollar|coins|wallet|credit-card|receipt|percent|piggy-bank|cart|tag|gift|scale|chart|trending-up|trending-down|target|flag|award|medal|trophy|book|bookmark|graduation-cap|file|folder|clipboard|paperclip|lightbulb|brain|bot|sparkles|eye|eye-off|search|filter|list|grid|layers|shield|shield-check|lock|lock-open|key|check|circle-check|circle-x|x|alert|info|help|plus|minus|pencil|trash|download|upload|refresh|external-link|link|arrow-left|arrow-right|arrow-up|arrow-down|menu|more-vertical|more-horizontal|star|star-half|star-off|heart|heart-off|play|pause|stop|rewind|fast-forward|skip-back|skip-forward|volume|volume-1|volume-2|volume-x|car|bus|train|plane|ship|bike|truck|rocket|stethoscope|coffee|utensils|bed|gamepad|leaf|sprout|mountain|waves|sun|moon|cloud-rain|snowflake|droplet|wind|flame|umbrella (or {svgPath: "…"})
• Image(url, description?, fit? (static), variant? (static)) — fit: contain|cover|fill|none|scaleDown · variant: icon|avatar|smallFeature|mediumFeature|largeFeature|header
• KeyValue(items, columns? (static)) — items: [{label, value}]
• List(children, direction? (static), align? (static)) — direction: vertical|horizontal · align: start|center|end|stretch
• Metric(label, value, delta?, tone? (static), caption?, trend?) — tone: positive|negative|neutral · trend: [numbers, oldest first]
• Modal(trigger (static), content (static)) — trigger, content: component variables
• Progress(label, value, max?, tone? (static), caption?) — tone: neutral|info|success|warning|danger|brand
• Row(children, justify? (static), align? (static)) — justify: center|end|spaceAround|spaceBetween|spaceEvenly|start|stretch · align: start|center|end|stretch
• Slider(label?, min? (static), max (static), value, steps? (static), checks? (static))
• Summary(headline, detail?, tone? (static), tags?) — tone: neutral|info|success|warning|danger|brand · tags: ["…"]
• Table(columns, rows, caption?, highlight?, highlightLabel?) — columns: ["…"] · rows: [[cell, …], …] (strings or numbers)
• Tabs(tabs (static)) — tabs: [{title, child}]
• Text(text, variant? (static)) — variant: caption|body
• TextField(label, value, placeholder?, variant? (static), checks? (static)) — variant: longText|number|shortText|obscured
• Timeline(items) — items: [{title, detail?, time?, status?, statusLabel?}]
• Video(url, posterUrl?)

Functions: and(values); email(value); formatCurrency(value, currency, decimals?, grouping?); formatDate(value, format); formatNumber(value, decimals?, grouping?); formatString(value); length(value, min?, max?); not(value); numeric(value, min?, max?); openUrl(url); or(values); pluralize(value, zero?, one?, two?, few?, many?, other); regex(value, pattern); required(value)
