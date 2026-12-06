# A2UI gallery

The example cards that ship with the A2UI v1.0 basic catalog (@a2ui/web_core 0.17.0), rewritten in A2UI Express for the Agent Studio catalog. Every card here compiles and renders in the portal.

Read them for **techniques**, not looks or content: how inputs bind to the data model and other components read the same path, how a List repeats a template over data, how a Modal keeps detail behind a button, how formatString / formatNumber / formatCurrency / formatDate present values, how Rows, Columns and nested Cards build layouts, how media and icons sit in a row. Their content is English demo data and their image URLs are placeholders: never copy data from here, and prefer Agent Studio's components (Summary, Metric, Compare, Table, Chart…) where they say it better than plain Text.

Search this file for a technique, e.g. `Shows:.*list template` or `Modal(`.

### Account Balance

Example of account balance demonstrating currency formatting.
Shows: formatCurrency, Icon, Divider.

```
<a2ui>
surface("gallery-account-balance")
$/accountName = "Primary Checking"
$/balance = 12458.32
$/lastUpdated = "Updated just now"
root = Card(main_column)
main_column = Column([header, balance, updated, divider, actions])
header = Row([account_icon, account_name], _, "center")
account_icon = Icon("payment")
account_name = Text($/accountName)
balance = Text(formatCurrency($/balance, "USD"))
updated = Text($/lastUpdated, "caption")
divider = Divider()
actions = Row([transfer_btn, pay_btn])
transfer_btn_text = Text("Transfer")
transfer_btn = Button(transfer_btn_text, _, Event("transfer", {}))
pay_btn_text = Text("Pay Bill")
pay_btn = Button(pay_btn_text, _, Event("pay_bill", {}))
</a2ui>
```

### Advanced Form Validator

Demonstrates complex validation logic and deeply nested formatting functions.
Shows: two-way binding, checks, formatString, formatDate.

```
<a2ui>
surface("gallery-advanced-validator")
$/formData/agree = false
$/formData/email = ""
$/formData/phone = ""
$/formData/zip = ""
$/now = "2025-12-15T12:00:00Z"
root = Card(main_column)
main_column = Column([welcome_text, email_field, phone_field, zip_field, terms_checkbox, submit_btn], _, "stretch")
welcome_text = Text(formatString("Hello! Today is ${formatDate(value: ${/now}, format: 'EEEE, MMMM d')}."))
email_field = TextField("Email Address", $/formData/email, ?email("Invalid email format"))
phone_field = TextField("Phone Number", $/formData/phone, ?regex(r"^\+?[0-9]{10,15}$", "Invalid phone format"))
zip_field = TextField("Zip Code", $/formData/zip, ?regex("^[0-9]{5}$", "Must be exactly 5 digits"))
terms_checkbox = CheckBox("I agree to the terms and conditions", $/formData/agree)
submit_btn_text = Text("Submit Registration")
submit_btn = Button(submit_btn_text, _, Event("register", {data: $/formData}), ?and([$/formData/agree, or([required($/formData/email), required($/formData/phone)]), required($/formData/zip)], "You must agree to terms AND provide either Email or Phone, plus a Zip code."))
</a2ui>
```

### Calendar Day

Example of calendar day demonstrating dynamic templating, relative paths, and date formatting.
Shows: list template, formatDate, Divider.

```
<a2ui>
surface("gallery-calendar-day")
$/date = "2025-12-28"
$/events = [{title: "Lunch", time: "12:00 - 12:45 PM"}, {title: "Q1 roadmap review", time: "1:00 - 2:00 PM"}, {title: "Team standup", time: "3:30 - 4:00 PM"}]
root = Card(main_column)
main_column = Column([header_row, divider, actions])
header_row = Row([date_col, events_col])
date_col = Column([day_name, day_number], _, "start")
day_name = Text(formatDate($/date, "EEEE"), "caption")
day_number = Text(formatDate($/date, "d"))
events_col = Column(_template($/events, event_template))
event_template = Column([event_title, event_time])
event_title = Text($title, "body")
event_time = Text($time, "caption")
divider = Divider()
actions = Row([add_btn, discard_btn])
add_btn_text = Text("Add to calendar")
add_btn = Button(add_btn_text, _, Event("add", {}))
discard_btn_text = Text("Discard")
discard_btn = Button(discard_btn_text, _, Event("discard", {}))
</a2ui>
```

### Chat Message

Example of chat message demonstrating templating and relative paths.
Shows: list template, formatDate, Image, Icon, Divider.

```
<a2ui>
surface("gallery-chat-message")
$/channelName = "project-updates"
$/messages = [{avatar: "https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=40&h=40&fit=crop", username: "Mike Chen", timestamp: "2025-12-15T10:32:00Z", text: "Just pushed the new API changes. Ready for review."}, {avatar: "https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=40&h=40&fit=crop", username: "Sarah Kim", timestamp: "2025-12-15T10:45:00Z", text: "Great! I'll take a look after standup."}]
root = Card(main_column)
main_column = Column([header, divider, messages_list])
header = Row([channel_icon, channel_name], _, "center")
channel_icon = Icon("info")
channel_name = Text($/channelName)
divider = Divider()
messages_list = Column(_template($/messages, message_template), _, "start")
message_template = Row([msg_avatar, msg_content], _, "start")
msg_avatar = Image($avatar, _, "cover", "avatar")
msg_content = Column([msg_header, msg_text])
msg_header = Row([msg_username, msg_time], _, "center")
msg_username = Text($username)
msg_time = Text(formatDate($timestamp, "h:mm a"), "caption")
msg_text = Text($text, "body")
</a2ui>
```

### ChildList Template Expansion

Demonstrates dynamic list generation using ChildList object templates.
Shows: list template, List.

```
<a2ui>
surface("gallery-child-list-template")
$/items = [{name: "Apple", quantity: 10}, {name: "Banana", quantity: 5}, {name: "Cherry", quantity: 20}]
root = Card(main_column)
main_column = Column([title_text, item_list], _, "stretch")
title_text = Text("### Dynamic Item List")
item_list = List(_template($/items, item_row))
item_row = Row([item_name, qty_label, item_qty])
item_name = Text($name)
qty_label = Text(" - Qty: ")
item_qty = Text($quantity)
</a2ui>
```

### Coffee Order

Example of coffee order demonstrating templating and currency formatting.
Shows: list template, formatCurrency, Icon, Divider.

```
<a2ui>
surface("gallery-coffee-order")
$/items = [{name: "Oat Milk Latte", size: "Grande, Extra Shot", price: 6.45}, {name: "Chocolate Croissant", size: "Warmed", price: 4.25}]
$/storeName = "Sunrise Coffee"
$/subtotal = 10.7
$/tax = 0.96
$/total = 11.66
root = Card(main_column)
main_column = Column([header, items_list, divider, totals, actions])
header = Row([coffee_icon, store_name], _, "center")
coffee_icon = Icon("favorite")
store_name = Text($/storeName)
items_list = Column(_template($/items, order_item_template))
order_item_template = Row([item_details, item_price], "spaceBetween", "start")
item_details = Column([item_name, item_size])
item_name = Text($name, "body")
item_size = Text($size, "caption")
item_price = Text(formatCurrency($price, "USD"), "body")
divider = Divider()
totals = Column([subtotal_row, tax_row, total_row])
subtotal_row = Row([subtotal_label, subtotal_value], "spaceBetween")
subtotal_label = Text("Subtotal", "caption")
subtotal_value = Text(formatCurrency($/subtotal, "USD"), "body")
tax_row = Row([tax_label, tax_value], "spaceBetween")
tax_label = Text("Tax", "caption")
tax_value = Text(formatCurrency($/tax, "USD"), "body")
total_row = Row([total_label, total_value], "spaceBetween")
total_label = Text("#### Total")
total_value = Text(formatCurrency($/total, "USD"))
actions = Row([purchase_btn, add_btn])
purchase_btn_text = Text("Purchase")
purchase_btn = Button(purchase_btn_text, _, Event("purchase", {}))
add_btn_text = Text("Add to cart")
add_btn = Button(add_btn_text, _, Event("add_to_cart", {}))
</a2ui>
```

### Contact Card

Example of contact card
Shows: Image, Icon, Divider.

```
<a2ui>
surface("gallery-contact-card")
$/avatar = "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100&h=100&fit=crop"
$/email = "david.park@company.com"
$/location = "San Francisco, CA"
$/name = "David Park"
$/phone = "+1 (555) 234-5678"
$/title = "Engineering Manager"
root = Card(main_column)
main_column = Column([avatar_image, name, title, divider, contact_info, actions], _, "center")
avatar_image = Image($/avatar, _, "cover", "avatar")
name = Text($/name)
title = Text($/title, "body")
divider = Divider()
contact_info = Column([phone_row, email_row, location_row])
phone_row = Row([phone_icon, phone_text], _, "center")
phone_icon = Icon("phone")
phone_text = Text($/phone, "body")
email_row = Row([email_icon, email_text], _, "center")
email_icon = Icon("mail")
email_text = Text($/email, "body")
location_row = Row([location_icon, location_text], _, "center")
location_icon = Icon("locationOn")
location_text = Text($/location, "body")
actions = Row([call_btn, message_btn])
call_btn_text = Text("Call")
call_btn = Button(call_btn_text, _, Event("call", {}))
message_btn_text = Text("Message")
message_btn = Button(message_btn_text, _, Event("message", {}))
</a2ui>
```

### Countdown Timer

Example of countdown timer demonstrating date formatting.
Shows: formatDate.

```
<a2ui>
surface("gallery-countdown-timer")
$/days = "14"
$/eventName = "Product Launch"
$/hours = "08"
$/minutes = "32"
$/targetDate = "2025-01-15"
root = Card(main_column)
main_column = Column([event_name, countdown_row, target_date], _, "center")
event_name = Text($/eventName)
countdown_row = Row([days_col, hours_col, minutes_col], "spaceAround")
days_col = Column([days_value, days_label], _, "center")
days_value = Text($/days)
days_label = Text("Days", "caption")
hours_col = Column([hours_value, hours_label], _, "center")
hours_value = Text($/hours)
hours_label = Text("Hours", "caption")
minutes_col = Column([minutes_value, minutes_label], _, "center")
minutes_value = Text($/minutes)
minutes_label = Text("Minutes", "caption")
target_date = Text(formatDate($/targetDate, "MMMM d, yyyy"), "body")
</a2ui>
```

### Credit Card

Example of credit card
Shows: Icon.

```
<a2ui>
surface("gallery-credit-card")
$/cardNumber = "•••• •••• •••• 4242"
$/cardType = "VISA"
$/expiryDate = "09/27"
$/holderName = "SARAH JOHNSON"
root = Card(main_column)
main_column = Column([card_type_row, card_number, card_details])
card_type_row = Row([card_icon, card_type], "spaceBetween", "center")
card_icon = Icon("payment")
card_type = Text($/cardType)
card_number = Text($/cardNumber)
card_details = Row([holder_col, expiry_col], "spaceBetween")
holder_col = Column([holder_label, holder_name])
holder_label = Text("CARD HOLDER", "caption")
holder_name = Text($/holderName, "body")
expiry_col = Column([expiry_label, expiry_date], _, "end")
expiry_label = Text("EXPIRES", "caption")
expiry_date = Text($/expiryDate, "body")
</a2ui>
```

### Email Compose

Example of email compose
Shows: Divider.

```
<a2ui>
surface("gallery-email-compose")
$/body = "Following up on our call. Please review the attached Q4 forecast and let me know if you have questions before the board meeting."
$/closing = "Best,"
$/from = "alex@acme.com"
$/greeting = "Hi Jordan,"
$/signature = "Alex"
$/subject = "Q4 Revenue Forecast"
$/to = "jordan@acme.com"
root = Card(main_column)
main_column = Column([from_row, to_row, subject_row, divider, message, actions])
from_row = Row([from_label, from_value], _, "center")
from_label = Text("FROM", "caption")
from_value = Text($/from, "body")
to_row = Row([to_label, to_value], _, "center")
to_label = Text("TO", "caption")
to_value = Text($/to, "body")
subject_row = Row([subject_label, subject_value], _, "center")
subject_label = Text("SUBJECT", "caption")
subject_value = Text($/subject, "body")
divider = Divider()
message = Column([greeting, body_text, closing, signature])
greeting = Text($/greeting, "body")
body_text = Text($/body, "body")
closing = Text($/closing, "body")
signature = Text($/signature, "body")
actions = Row([send_btn, discard_btn])
send_btn_text = Text("Send email")
send_btn = Button(send_btn_text, _, Event("send", {}))
discard_btn_text = Text("Discard")
discard_btn = Button(discard_btn_text, _, Event("discard", {}))
</a2ui>
```

### Event Detail

Example of event detail demonstrating date and string formatting.
Shows: formatString, formatDate, Icon, Divider.

```
<a2ui>
surface("gallery-event-detail")
$/description = "Review final product specs and marketing materials before the Q1 launch."
$/end = "2025-12-19T15:30:00Z"
$/location = "Conference Room A, Building 2"
$/start = "2025-12-19T14:00:00Z"
$/title = "Product Launch Meeting"
root = Card(main_column)
main_column = Column([title, time_row, location_row, description, divider, actions])
title = Text($/title)
time_row = Row([time_icon, time_text], _, "center")
time_icon = Icon("calendarToday")
time_text = Text(formatString("${formatDate(value: ${/start}, format: 'E, MMM d')} • ${formatDate(value: ${/start}, format: 'h:mm a')} - ${formatDate(value: ${/end}, format: 'h:mm a')}"), "body")
location_row = Row([location_icon, location_text], _, "center")
location_icon = Icon("locationOn")
location_text = Text($/location, "body")
description = Text($/description, "body")
divider = Divider()
actions = Row([accept_btn, decline_btn])
accept_btn_text = Text("Accept")
accept_btn = Button(accept_btn_text, _, Event("accept", {}))
decline_btn_text = Text("Decline")
decline_btn = Button(decline_btn_text, _, Event("decline", {}))
</a2ui>
```

### Financial Data Grid

Demonstrates complex layout weighting and alignment using Rows and Columns with templates.
Shows: list template, formatString, formatCurrency, List, Icon.

```
<a2ui>
surface("gallery-financial-grid")
$/assets = [{name: "Bitcoin", symbol: "BTC", price: 43500.25, change: 1.2, marketCap: 850000000000}, {name: "Ethereum", symbol: "ETH", price: 2250.5, change: -0.5, marketCap: 270000000000}, {name: "Solana", symbol: "SOL", price: 95.8, change: 5.4, marketCap: 40000000000}]
root = Card(main_column)
main_column = Column([header_row, grid_list], _, "stretch")
header_row = Row([col_asset, col_price, col_change, col_market_cap], _, "center")
col_asset = Text("Asset", "caption", 2)
col_price = Text("Price", "caption", 1)
col_change = Text("24h Change", "caption", 1)
col_market_cap = Text("Market Cap", "caption", 1.5)
grid_list = List(_template($/assets, row_template))
row_template = Row([asset_info, asset_price, asset_change, asset_market_cap], _, "center")
asset_info = Row([asset_icon, asset_name_col], _, "center", 2)
asset_icon = Icon("payment")
asset_name_col = Column([asset_name, asset_symbol])
asset_name = Text($name, "body")
asset_symbol = Text($symbol, "caption")
asset_price = Text(formatCurrency($price, "USD"), _, 1)
asset_change = Text(formatString("${change}%"), _, 1)
asset_market_cap = Text(formatCurrency($marketCap, "USD"), _, 1.5)
</a2ui>
```

### Flight Status

Example of flight status demonstrating date formatting.
Shows: formatString, formatDate, Icon, Divider.

```
<a2ui>
surface("gallery-flight-status")
$/arrivalTime = "2025-12-15T14:30:00Z"
$/date = "2025-12-15"
$/departureTime = "2025-12-15T10:15:00Z"
$/destination = "New York"
$/flightNumber = "OS 87"
$/origin = "Vienna"
$/status = "On Time"
root = Card(main_column)
main_column = Column([header_row, route_row, divider, times_row], _, "stretch")
header_row = Row([header_left, date], "spaceBetween", "center")
header_left = Row([flight_indicator, flight_number], _, "center")
flight_indicator = Icon("send")
flight_number = Text($/flightNumber)
date = Text(formatDate($/date, "E, MMM d"), "caption")
route_row = Row([origin, arrow, destination], _, "center")
origin = Text(formatString("## ${/origin}"))
arrow = Text("## →")
destination = Text(formatString("## ${/destination}"))
divider = Divider()
times_row = Row([departure_col, status_col, arrival_col], "spaceBetween")
departure_col = Column([departure_label, departure_time], _, "start")
departure_label = Text("Departs", "caption")
departure_time = Text(formatDate($/departureTime, "h:mm a"))
status_col = Column([status_label, status_value], _, "center")
status_label = Text("Status", "caption")
status_value = Text($/status, "body")
arrival_col = Column([arrival_label, arrival_time], _, "end")
arrival_label = Text("Arrives", "caption")
arrival_time = Text(formatDate($/arrivalTime, "h:mm a"))
</a2ui>
```

### Incremental Dashboard

Demonstrates structural evolution of a UI where loading placeholders are incrementally replaced by actual components.
Shows: list template, incremental updates, List.

```
<a2ui>
surface("gallery-incremental-dashboard")
root = Column([header, content_grid], _, "stretch")
header = Text("## System Dashboard")
content_grid = Row([left_panel, right_panel])
left_panel = Column([panel_a_loading], _, _, 1)
right_panel = Column([panel_b_loading], _, _, 1)
panel_a_loading = Text("Loading analytics...", "caption")
panel_b_loading = Text("Loading logs...", "caption")
surface("gallery-incremental-dashboard")
left_panel = Column([analytics_card], _, _, 1)
analytics_card = Card(analytics_text)
analytics_text = Text("Analytics are ready.", "body")
surface("gallery-incremental-dashboard")
right_panel = Column([logs_list], _, _, 1)
logs_list = List(_template($/logs, log_template))
log_template = Text($message, "caption")
surface("gallery-incremental-dashboard")
$/ = {logs: [{message: "System boot complete."}, {message: "All services healthy."}, {message: "Waiting for user input."}]}
</a2ui>
```

### Live Invitation Builder

Demonstrates reactive two-way binding where editor inputs update a live preview in real-time.
Shows: two-way binding, formatString, formatDate, Image, DateTimeInput, ChoicePicker.

```
<a2ui>
surface("gallery-invitation-builder")
$/event/date = "2025-07-15T19:00:00Z"
$/event/guest = "Alex Johnson"
$/event/location = ["terrace"]
$/event/name = "Summer Gala"
root = Column([header, main_content], _, "stretch")
header = Text("# Invitation Builder")
main_content = Row([editor_col, preview_col], _, "start")
editor_col = Column([editor_title, event_name_input, guest_input, date_input, location_picker], _, "stretch", 1)
editor_title = Text("### Customize your invitation")
event_name_input = TextField("Event Name", $/event/name)
guest_input = TextField("Guest of Honor", $/event/guest)
date_input = DateTimeInput($/event/date, true, true, _, _, "Event Date & Time")
location_picker = ChoicePicker("Location", "mutuallyExclusive", [{label: "Grand Ballroom", value: "ballroom"}, {label: "Sunset Terrace", value: "terrace"}, {label: "Garden Pavillion", value: "garden"}], $/event/location, "chips")
preview_col = Column([preview_title, invitation_card], _, "center", 1)
preview_title = Text("Live Preview", "caption")
invitation_card = Card(invitation_content)
invitation_content = Column([invite_image, invite_event_name, invite_guest_row, invite_date_text, invite_location_text], _, "center")
invite_image = Image("https://images.unsplash.com/photo-1511795409834-ef04bbd61622?w=400&h=200&fit=crop", _, _, "mediumFeature")
invite_event_name = Text($/event/name)
invite_guest_row = Row([invite_for_text, invite_guest_name], _, "center")
invite_for_text = Text("Celebrating", "body")
invite_guest_name = Text($/event/guest)
invite_date_text = Text(formatDate($/event/date, "EEEE, MMMM d, yyyy 'at' h:mm a"), "body")
invite_location_text = Text(formatString("Location: ${/event/location/0}"), "caption")
</a2ui>
```

### Login Form with Validation

Example of login form demonstrating validation checks and logic.
Shows: two-way binding, checks, Divider.

```
<a2ui>
surface("gallery-login-form")
$/email = ""
$/password = ""
root = Card(main_column)
main_column = Column([header, email_field, password_field, login_btn, divider, signup_text])
header = Column([title, subtitle], _, "center")
title = Text("## Welcome back")
subtitle = Text("Sign in to your account", "caption")
email_field = TextField("Email", $/email, [?required("Email is required"), ?email("Please enter a valid email address")])
password_field = TextField("Password", $/password, _, "obscured", [?required("Password is required"), ?length(8, _, "Password must be at least 8 characters long")])
login_btn_text = Text("Sign in")
login_btn = Button(login_btn_text, _, Event("login", {email: $/email}), ?and([email($/email), length($/password, 8)], "Please fix errors before signing in"))
divider = Divider()
signup_text = Row([no_account, signup_link], "center")
no_account = Text("Don't have an account?", "caption")
signup_link_text = Text("Sign up")
signup_link = Button(signup_link_text, _, Event("signup", {}))
</a2ui>
```

### Markdown Text Support

Demonstrates Markdown rendering in Text component.

```
<a2ui>
surface("gallery-markdown-text")
root = Card(main_column)
main_column = Column([title_text, markdown_content], _, "stretch")
title_text = Text("### Markdown Rendering")
markdown_content = Text("""# Heading 1

This is **bold** text and *italic* text.

- List item 1
- List item 2

[Link to Google](https://google.com)""")
</a2ui>
```

### Modal Sample

Example of Modal component showing a trigger and content.
Shows: Modal.

```
<a2ui>
surface("modal-sample-surface")
root = Column([title, modal_comp])
title = Text("## Modal Component Sample")
modal_comp = Modal(open_btn, modal_content)
open_btn_text = Text("Open Modal")
open_btn = Button(open_btn_text, _, Event("openModalEvent", {}))
modal_content = Column([modal_text])
modal_text = Text("This is the content inside the modal.")
</a2ui>
```

### Movie Card

Example of movie card demonstrating Modal and Video components.
Shows: Modal, Image, Icon, Video.

```
<a2ui>
surface("gallery-movie-card")
$/genre = "Sci-Fi • Adventure • Drama"
$/poster = "https://images.unsplash.com/photo-1536440136628-849c177e76a1?w=200&h=300&fit=crop"
$/rating = "8.7/10"
$/runtime = "2h 49min"
$/title = "Interstellar"
$/trailerUrl = "https://www.w3schools.com/html/mov_bbb.mp4"
$/year = "(2014)"
root = Card(main_column)
main_column = Column([poster, content, trailer_modal])
poster = Image($/poster, _, "cover")
content = Column([title_row, genre, rating_row, runtime, watch_trailer_btn])
title_row = Row([movie_title, year], _, "start")
movie_title = Text($/title)
year = Text($/year, "caption")
genre = Text($/genre, "caption")
rating_row = Row([star_icon, rating_value], _, "center")
star_icon = Icon("star")
rating_value = Text($/rating, "body")
runtime = Row([time_icon, runtime_text], _, "center")
time_icon = Icon("calendarToday")
runtime_text = Text($/runtime, "caption")
watch_trailer_btn_text = Text("Watch Trailer")
watch_trailer_btn = Button(watch_trailer_btn_text, _, Event("open_trailer"))
trailer_modal = Modal(watch_trailer_btn, trailer_video)
trailer_video = Video($/trailerUrl)
</a2ui>
```

### Music Player

Example of music player
Shows: two-way binding, Image, Icon, Slider.

```
<a2ui>
surface("gallery-music-player")
$/album = "After Hours"
$/albumArt = "https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f?w=300&h=300&fit=crop"
$/artist = "The Weeknd"
$/currentTime = "1:48"
$/playIcon = "pause"
$/progress = 0.45
$/title = "Blinding Lights"
$/totalTime = "4:22"
root = Card(main_column)
main_column = Column([album_art, track_info, progress, time_row, controls], _, "center")
album_art = Image($/albumArt, _, "cover")
track_info = Column([song_title, artist], _, "center")
song_title = Text($/title)
artist = Text($/artist, "caption")
progress = Slider(_, _, 1, $/progress)
time_row = Row([current_time, total_time], "spaceBetween")
current_time = Text($/currentTime, "caption")
total_time = Text($/totalTime, "caption")
controls = Row([prev_btn, play_btn, next_btn], "center")
prev_btn_icon = Icon("skipPrevious")
prev_btn = Button(prev_btn_icon, _, Event("previous", {}))
play_btn_icon = Icon($/playIcon)
play_btn = Button(play_btn_icon, _, Event("playPause", {}))
next_btn_icon = Icon("skipNext")
next_btn = Button(next_btn_icon, _, Event("next", {}))
</a2ui>
```

### Notification Permission

Example of notification permission
Shows: Icon.

```
<a2ui>
surface("gallery-notification-permission")
$/description = "Get alerts for order status changes"
$/icon = "check"
$/title = "Enable notification"
root = Card(main_column)
main_column = Column([icon, title, description, actions], _, "center")
icon = Icon($/icon)
title = Text($/title)
description = Text($/description, "body")
actions = Row([yes_btn, no_btn], "center")
yes_btn_text = Text("Yes")
yes_btn = Button(yes_btn_text, _, Event("accept", {}))
no_btn_text = Text("No")
no_btn = Button(no_btn_text, _, Event("decline", {}))
</a2ui>
```

### Podcast Episode

Example of podcast episode demonstrating AudioPlayer and date formatting.
Shows: formatDate, Image, AudioPlayer.

```
<a2ui>
surface("gallery-podcast-episode")
$/artwork = "https://images.unsplash.com/photo-1478737270239-2f02b77fc618?w=100&h=100&fit=crop"
$/audioUrl = "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3"
$/date = "2024-12-15"
$/description = "How AI is transforming the way we design and build products."
$/duration = "45 min"
$/episodeTitle = "The Future of AI in Product Design"
$/showName = "Tech Talk Daily"
root = Card(main_row)
main_row = Row([artwork, content], _, "start")
artwork = Image($/artwork, _, "cover")
content = Column([show_name, episode_title, meta_row, description, audio_player])
show_name = Text($/showName, "caption")
episode_title = Text($/episodeTitle)
meta_row = Row([duration, date])
duration = Text($/duration, "caption")
date = Text(formatDate($/date, "MMM d, yyyy"), "caption")
description = Text($/description, "body")
audio_player = AudioPlayer($/audioUrl, $/episodeTitle)
</a2ui>
```

### Product Card

Example of product card demonstrating currency formatting and pluralization.
Shows: formatString, formatNumber, formatCurrency, pluralize, Image.

```
<a2ui>
surface("gallery-product-card")
$/imageUrl = "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=300&h=200&fit=crop"
$/name = "Wireless Headphones Pro"
$/originalPrice = 249.99
$/price = 199.99
$/reviewCount = 2847
$/stars = "★★★★★"
root = Card(main_column)
main_column = Column([image, details])
image = Image($/imageUrl, _, "cover")
details = Column([name, rating_row, price_row, actions])
name = Text($/name)
rating_row = Row([stars, reviews], _, "center")
stars = Text($/stars, "body")
reviews = Text(formatString("(${formatNumber(value: ${/reviewCount})} ${pluralize(value: ${/reviewCount}, one: 'review', other: 'reviews')})"), "caption")
price_row = Row([price, original_price], _, "start")
price = Text(formatCurrency($/price, "USD"))
original_price = Text(formatCurrency($/originalPrice, "USD"), "caption")
actions = Row([add_cart_btn])
add_cart_btn_text = Text("Add to Cart")
add_cart_btn = Button(add_cart_btn_text, "primary", Event("addToCart", {}))
</a2ui>
```

### Purchase Complete

Example of purchase complete demonstrating currency formatting.
Shows: formatCurrency, Image, Icon, Divider.

```
<a2ui>
surface("gallery-purchase-complete")
$/deliveryDate = "Arrives Dec 18 - Dec 20"
$/price = 199.99
$/productImage = "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=100&h=100&fit=crop"
$/productName = "Wireless Headphones Pro"
$/seller = "TechStore Official"
root = Card(main_column)
main_column = Column([success_icon, title, product_row, divider, details_col, view_btn], _, "center")
success_icon = Icon("check")
title = Text("## Purchase Complete")
product_row = Row([product_image, product_info], _, "center")
product_image = Image($/productImage, _, "cover")
product_info = Column([product_name, product_price])
product_name = Text($/productName)
product_price = Text(formatCurrency($/price, "USD"), "body")
divider = Divider()
details_col = Column([delivery_row, seller_row])
delivery_row = Row([delivery_icon, delivery_text], _, "center")
delivery_icon = Icon("arrowForward")
delivery_text = Text($/deliveryDate, "body")
seller_row = Row([seller_label, seller_name])
seller_label = Text("Sold by:", "caption")
seller_name = Text($/seller, "body")
view_btn_text = Text("View Order Details")
view_btn = Button(view_btn_text, _, Event("view_details", {}))
</a2ui>
```

### Recipe Card

Example of recipe card demonstrating Tabs and pluralization.
Shows: list template, formatString, formatNumber, pluralize, Tabs, Image, Icon.

```
<a2ui>
surface("gallery-recipe-card")
$/cookTime = "20 min cook"
$/image = "https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=300&h=180&fit=crop"
$/ingredients = [{text: "1 cup quinoa"}, {text: "2 cups water"}, {text: "1 cucumber, diced"}, {text: "1 cup cherry tomatoes, halved"}]
$/instructions = [{text: "1. Rinse quinoa and bring to a boil in water."}, {text: "2. Reduce heat and simmer for 15 minutes."}, {text: "3. Fluff with a fork and let cool."}, {text: "4. Mix with diced vegetables."}]
$/prepTime = "15 min prep"
$/rating = "4.9"
$/reviewCount = 1247
$/servings = "Serves 4"
$/title = "Mediterranean Quinoa Bowl"
root = Card(tabs_container)
tabs_container = Tabs([{title: "Overview", child: overview_col}, {title: "Ingredients", child: ingredients_list}, {title: "Instructions", child: instructions_list}])
overview_col = Column([recipe_image, overview_content])
recipe_image = Image($/image, _, "cover")
overview_content = Column([title, rating_row, times_row, servings])
title = Text($/title)
rating_row = Row([star_icon, rating, review_count], _, "center")
star_icon = Icon("star")
rating = Text($/rating, "body")
review_count = Text(formatString("(${formatNumber(value: ${/reviewCount})} ${pluralize(value: ${/reviewCount}, one: 'review', other: 'reviews')})"), "caption")
times_row = Row([prep_time, cook_time])
prep_time = Row([prep_icon, prep_text], _, "center")
prep_icon = Icon("calendarToday")
prep_text = Text($/prepTime, "caption")
cook_time = Row([cook_icon, cook_text], _, "center")
cook_icon = Icon("warning")
cook_text = Text($/cookTime, "caption")
servings = Text($/servings, "caption")
ingredients_list = Column(_template($/ingredients, item_template))
instructions_list = Column(_template($/instructions, item_template))
item_template = Text($text, "body")
</a2ui>
```

### Restaurant Card

Example of restaurant card
Shows: Image, Icon.

```
<a2ui>
surface("gallery-restaurant-card")
$/cuisine = "Italian • Pasta • Wine Bar"
$/deliveryTime = "25-35 min"
$/distance = "0.8 mi"
$/image = "https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?w=300&h=150&fit=crop"
$/name = "The Italian Kitchen"
$/priceRange = "$$$"
$/rating = "4.8"
$/reviewCount = "(2,847 reviews)"
root = Card(main_column)
main_column = Column([restaurant_image, content])
restaurant_image = Image($/image, _, "cover")
content = Column([name_row, cuisine, rating_row, details_row])
name_row = Row([restaurant_name, price_range], "spaceBetween", "center")
restaurant_name = Text($/name)
price_range = Text($/priceRange, "body")
cuisine = Text($/cuisine, "caption")
rating_row = Row([star_icon, rating, reviews], _, "center")
star_icon = Icon("star")
rating = Text($/rating, "body")
reviews = Text($/reviewCount, "caption")
details_row = Row([distance, delivery_time])
distance = Text($/distance, "caption")
delivery_time = Text($/deliveryTime, "caption")
</a2ui>
```

### Complex Layout

Simple example demonstrating basic catalog components.
Shows: two-way binding.

```
<a2ui>
surface("gallery-complex-layout")
root = Column([header, form_row, footer], "spaceBetween", "stretch")
header = Text("# User Profile Form")
form_row = Row([first_name, last_name], "start", "start")
first_name = TextField("First Name", $/firstName, _, _, 1)
last_name = TextField("Last Name", $/lastName, _, _, 1)
footer = Text("Please fill out all fields.", "caption")
</a2ui>
```

### Formatted Text

Simple example demonstrating basic catalog components.
Shows: two-way binding, formatString.

```
<a2ui>
surface("gallery-formatted-text")
root = Column([input_field, result_label, result_text], "start", "stretch")
input_field = TextField("Type something:", $/inputValue, _, "shortText")
result_label = Text("Formatted output:", "caption")
result_text = Text(formatString("You typed: ${/inputValue}"), "body")
</a2ui>
```

### Incremental

Simple example demonstrating basic catalog components.
Shows: list template, incremental updates.

```
<a2ui>
surface("gallery-incremental")
$/restaurants = [{title: "The Golden Fork", subtitle: "Fine Dining & Spirits", address: "123 Gastronomy Lane"}, {title: "Ocean's Bounty", subtitle: "Fresh Daily Seafood", address: "456 Shoreline Dr"}, {title: "Pizzeria Roma", subtitle: "Authentic Wood-Fired Pizza", address: "789 Napoli Way"}]
root = Column(_template($/restaurants, restaurant_card))
surface("gallery-incremental")
restaurant_card = Column([rc_title, rc_subtitle, rc_address])
rc_title = Text($title)
rc_subtitle = Text($subtitle)
rc_address = Text($address)
surface("gallery-incremental")
$/restaurants/3 = {title: "Spice Route", subtitle: "Exotic Flavors from the East", address: "101 Silk Road St"}
surface("gallery-incremental")
restaurant_card = Column([rc_title, rc_subtitle, rc_address, rc_button])
rc_button = Button(rc_button_label, _, Event("book_now", {restaurantName: $title}))
rc_button_label = Text("Book now")
</a2ui>
```

### Interactive Button

Simple example demonstrating basic catalog components.

```
<a2ui>
surface("gallery-interactive-button")
root = Column([title, action_button], "center", "center")
title = Text("Click the button below", "body")
action_button = Button(button_label, "primary", Event("button_clicked", {}))
button_label = Text("Click Me")
</a2ui>
```

### Row Layout

Simple example demonstrating basic catalog components.

```
<a2ui>
surface("gallery-row-layout")
root = Row([left_text, right_text], "spaceBetween", "center")
left_text = Text("Left Content", "body")
right_text = Text("Right Content", "caption")
</a2ui>
```

### Simple Login Form

Simple example demonstrating basic catalog components.
Shows: two-way binding.

```
<a2ui>
surface("gallery-simple-login-form")
root = Column([form_title, username_field, password_field, submit_button], "start", "stretch")
form_title = Text("## Login")
username_field = TextField("Username", $/username, _, "shortText")
password_field = TextField("Password", $/password, _, "obscured")
submit_button = Button(submit_label, "primary", Event("login_submitted", {user: $/username, pass: $/password}))
submit_label = Text("Sign In")
</a2ui>
```

### Simple Text

Simple example demonstrating basic catalog components.

```
<a2ui>
surface("gallery-simple-text")
root = Text("# Hello, Minimal Catalog!")
</a2ui>
```

### Shipping Status

Example of shipping status demonstrating templating and relative paths.
Shows: list template, Icon, Divider.

```
<a2ui>
surface("gallery-shipping-status")
$/eta = "Estimated delivery: Today by 8 PM"
$/steps = [{icon: "check", label: "Order Placed"}, {icon: "check", label: "Shipped"}, {icon: "send", label: "Out for Delivery"}, {icon: "check", label: "Delivered"}]
$/trackingNumber = "Tracking: 1Z999AA10123456784"
root = Card(main_column)
main_column = Column([header, tracking_number, divider, steps_list, eta])
header = Row([package_icon, title], _, "center")
package_icon = Icon("info")
title = Text("### Package Status")
tracking_number = Text($/trackingNumber, "caption")
divider = Divider()
steps_list = Column(_template($/steps, step_item_template))
step_item_template = Row([step_icon, step_text], _, "center")
step_icon = Icon($icon)
step_text = Text($label, "body")
eta = Row([eta_icon, eta_text], _, "center")
eta_icon = Icon("calendarToday")
eta_text = Text($/eta, "body")
</a2ui>
```

### Software Purchase

Example of software purchase demonstrating currency formatting and ChoicePicker.
Shows: two-way binding, formatString, formatCurrency, Divider, ChoicePicker.

```
<a2ui>
surface("gallery-software-purchase")
$/billingPeriod = ["annual"]
$/productName = "Design Suite Pro"
$/seats = "10 seats"
$/total = 1188
root = Card(main_column)
main_column = Column([title, product_name, divider1, options, divider2, total_row, actions])
title = Text("### Purchase License")
product_name = Text($/productName)
divider1 = Divider()
options = Column([seats_row, period_row])
seats_row = Row([seats_label, seats_value], "spaceBetween", "center")
seats_label = Text("Number of seats", "body")
seats_value = Text($/seats)
period_row = Row([period_label, period_picker], "spaceBetween", "center")
period_label = Text("Billing period", "body")
period_picker = ChoicePicker(_, "mutuallyExclusive", [{label: "Annual", value: "annual"}, {label: "Monthly", value: "monthly"}], $/billingPeriod, "chips")
divider2 = Divider()
total_row = Row([total_label, total_value], "spaceBetween", "center")
total_label = Text("#### Total")
total_value = Text(formatString("${formatCurrency(value: ${/total}, currency: 'USD')}/year"))
actions = Row([confirm_btn, cancel_btn])
confirm_btn_text = Text("Confirm Purchase")
confirm_btn = Button(confirm_btn_text, _, Event("confirm", {}))
cancel_btn_text = Text("Cancel")
cancel_btn = Button(cancel_btn_text, _, Event("cancel", {}))
</a2ui>
```

### Sports Player

Example of sports player
Shows: Image, Divider.

```
<a2ui>
surface("gallery-sports-player")
$/number = "#23"
$/playerImage = "https://images.unsplash.com/photo-1546519638-68e109498ffc?w=200&h=200&fit=crop"
$/playerName = "Marcus Johnson"
$/stat1/label = "PPG"
$/stat1/value = "28.4"
$/stat2/label = "RPG"
$/stat2/value = "7.2"
$/stat3/label = "APG"
$/stat3/value = "6.8"
$/team = "LA Lakers"
root = Card(main_column)
main_column = Column([player_image, player_info, divider, stats_row], _, "center")
player_image = Image($/playerImage, _, "cover")
player_info = Column([player_name, player_details], _, "center")
player_name = Text($/playerName)
player_details = Row([player_number, player_team], _, "center")
player_number = Text($/number)
player_team = Text($/team, "caption")
divider = Divider()
stats_row = Row([stat1, stat2, stat3], "spaceAround")
stat1 = Column([stat1_value, stat1_label], _, "center")
stat1_value = Text($/stat1/value)
stat1_label = Text($/stat1/label, "caption")
stat2 = Column([stat2_value, stat2_label], _, "center")
stat2_value = Text($/stat2/value)
stat2_label = Text($/stat2/label, "caption")
stat3 = Column([stat3_value, stat3_label], _, "center")
stat3_value = Text($/stat3/value)
stat3_label = Text($/stat3/label, "caption")
</a2ui>
```

### Stats Card

Example of stats card demonstrating currency and number formatting.
Shows: formatString, formatCurrency, Icon.

```
<a2ui>
surface("gallery-stats-card")
$/icon = "payment"
$/metricName = "Monthly Revenue"
$/trendIcon = "arrowForward"
$/trendPercent = 12.5
$/value = 48294
root = Card(main_column)
main_column = Column([header, value, trend_row])
header = Row([metric_icon, metric_name], _, "center")
metric_icon = Icon($/icon)
metric_name = Text($/metricName, "caption")
value = Text(formatCurrency($/value, "USD"))
trend_row = Row([trend_icon, trend_text], _, "center")
trend_icon = Icon($/trendIcon)
trend_text = Text(formatString("+${/trendPercent}% from last month"), "body")
</a2ui>
```

### Step Counter

Example of step counter demonstrating number formatting.
Shows: formatString, formatNumber, Icon, Divider.

```
<a2ui>
surface("gallery-step-counter")
$/calories = 312
$/distance = 3.8
$/goal = 10000
$/progress = 84
$/steps = 8432
root = Card(main_column)
main_column = Column([header, steps_display, goal_text, divider, stats_row], _, "center")
header = Row([steps_icon, title], _, "center")
steps_icon = Icon("person")
title = Text("#### Today's Steps")
steps_display = Text(formatNumber($/steps))
goal_text = Text(formatString("${/progress}% of ${formatNumber(value: ${/goal})} goal"), "body")
divider = Divider()
stats_row = Row([distance_col, calories_col], "spaceAround")
distance_col = Column([distance_value, distance_label], _, "center")
distance_value = Text(formatString("${/distance} mi"))
distance_label = Text("Distance", "caption")
calories_col = Column([calories_value, calories_label], _, "center")
calories_value = Text(formatNumber($/calories))
calories_label = Text("Calories", "caption")
</a2ui>
```

### Task Card

Example of task card demonstrating CheckBox and DateTimeInput.
Shows: two-way binding, Icon, DateTimeInput.

```
<a2ui>
surface("gallery-task-card")
$/completed = false
$/description = "Review and approve the authentication module changes."
$/dueDate = "2025-12-15T17:00:00Z"
$/priorityIcon = "warning"
$/project = "Backend"
$/title = "Review pull request"
root = Card(main_row)
main_row = Row([status_checkbox, content, priority], _, "start")
status_checkbox = CheckBox("", $/completed)
content = Column([title, description, meta_row])
title = Text($/title)
description = Text($/description, "body")
meta_row = Row([due_date_input, project], _, "center")
due_date_input = DateTimeInput($/dueDate, true, true, _, _, "Due")
project = Text($/project, "caption")
priority = Icon($/priorityIcon)
</a2ui>
```

### Track List

Example of track list demonstrating templating, relative paths, and number formatting.
Shows: list template, formatNumber, Image, Icon, Divider.

```
<a2ui>
surface("gallery-track-list")
$/playlistName = "Focus Flow"
$/tracks = [{number: 1, art: "https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=50&h=50&fit=crop", title: "Weightless", artist: "Marconi Union", duration: "8:09"}, {number: 2, art: "https://images.unsplash.com/photo-1511379938547-c1f69419868d?w=50&h=50&fit=crop", title: "Clair de Lune", artist: "Debussy", duration: "5:12"}, {number: 3, art: "https://images.unsplash.com/photo-1507838153414-b4b713384a76?w=50&h=50&fit=crop", title: "Ambient Light", artist: "Brian Eno", duration: "6:45"}]
root = Card(main_column)
main_column = Column([header, divider, tracks_list])
header = Row([playlist_icon, playlist_name], _, "center")
playlist_icon = Icon("play")
playlist_name = Text($/playlistName)
divider = Divider()
tracks_list = Column(_template($/tracks, track_item_template))
track_item_template = Row([track_num, track_art, track_info, track_duration], _, "center")
track_num = Text(formatNumber($number), "caption")
track_art = Image($art, _, "cover")
track_info = Column([track_title, track_artist])
track_title = Text($title, "body")
track_artist = Text($artist, "caption")
track_duration = Text($duration, "caption")
</a2ui>
```

### User Profile

Example of user profile demonstrating number formatting.
Shows: formatNumber, Image.

```
<a2ui>
surface("gallery-user-profile")
$/avatar = "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=150&h=150&fit=crop"
$/bio = "Product Designer at Tech Co. Creating delightful experiences."
$/followText = "Follow"
$/followers = 12400
$/following = 892
$/name = "Sarah Chen"
$/posts = 347
$/username = "@sarahchen"
root = Card(main_column)
main_column = Column([header, info, bio, stats_row, follow_btn], _, "center")
header = Image($/avatar, _, "cover", "avatar")
info = Column([name, username], _, "center")
name = Text($/name)
username = Text($/username, "caption")
bio = Text($/bio, "body")
stats_row = Row([followers_col, following_col, posts_col], "spaceAround")
followers_col = Column([followers_count, followers_label], _, "center")
followers_count = Text(formatNumber($/followers))
followers_label = Text("Followers", "caption")
following_col = Column([following_count, following_label], _, "center")
following_count = Text(formatNumber($/following))
following_label = Text("Following", "caption")
posts_col = Column([posts_count, posts_label], _, "center")
posts_count = Text(formatNumber($/posts))
posts_label = Text("Posts", "caption")
follow_btn_text = Text($/followText)
follow_btn = Button(follow_btn_text, _, Event("follow", {}))
</a2ui>
```

### Weather Current

Example of weather current demonstrating templating and string formatting.
Shows: list template, formatString, formatDate.

```
<a2ui>
surface("gallery-weather-current")
$/description = "Clear skies with light breeze"
$/forecast = [{date: "2025-12-16", icon: "☀️", temp: 74}, {date: "2025-12-17", icon: "☀️", temp: 76}, {date: "2025-12-18", icon: "⛅", temp: 71}, {date: "2025-12-19", icon: "☀️", temp: 73}, {date: "2025-12-20", icon: "☀️", temp: 75}]
$/location = "Austin, TX"
$/tempHigh = 72
$/tempLow = 58
root = Card(main_column)
main_column = Column([temp_row, location, description, forecast_row], _, "center")
temp_row = Row([temp_high, temp_low], _, "start")
temp_high = Text(formatString("# ${/tempHigh}°"))
temp_low = Text(formatString("## ${/tempLow}°"))
location = Text(formatString("### ${/location}"))
description = Text($/description, "caption")
forecast_row = Row(_template($/forecast, forecast_day_template), "spaceAround")
forecast_day_template = Column([day_name, day_icon, day_temp], _, "center")
day_name = Text(formatDate($date, "E"), "caption")
day_icon = Text($icon)
day_temp = Text(formatString("${temp}°"), "caption")
</a2ui>
```

### Workout Summary

Example of workout summary demonstrating number and date formatting.
Shows: formatString, formatNumber, formatDate, Icon, Divider.

```
<a2ui>
surface("gallery-workout-summary")
$/calories = 385
$/date = "2025-12-15T07:30:00Z"
$/distance = 5.2
$/duration = "32:15"
$/icon = "favorite"
$/workoutType = "Morning Run"
root = Card(main_column)
main_column = Column([header, divider, metrics_row, date])
header = Row([workout_icon, title], _, "center")
workout_icon = Icon($/icon)
title = Text("### Workout Complete")
divider = Divider()
metrics_row = Row([duration_col, calories_col, distance_col], "spaceAround")
duration_col = Column([duration_value, duration_label], _, "center")
duration_value = Text($/duration)
duration_label = Text("Duration", "caption")
calories_col = Column([calories_value, calories_label], _, "center")
calories_value = Text(formatNumber($/calories))
calories_label = Text("Calories", "caption")
distance_col = Column([distance_value, distance_label], _, "center")
distance_value = Text(formatString("${/distance} km"))
distance_label = Text("Distance", "caption")
date = Text(formatDate($/date, "EEEE, MMM d 'at' h:mm a"), "caption")
</a2ui>
```
