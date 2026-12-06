# A2UI composition techniques

Worked examples of the techniques listed in SKILL.md. Borrow the technique, not the content.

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
