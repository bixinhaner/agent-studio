/**
 * Agent Studio's own A2UI components, added to the pruned basic catalog.
 *
 * They are general presentation primitives (table, chart, metric, status
 * badge, progress, callout, timeline, key-value sheet, code, collapsible),
 * not business scenarios: the model decides what a reply needs. The
 * definitions are an A2UI v1.0 catalog document, so the compiler, the
 * validator script and the generated skill read exactly what the renderer
 * implements (`a2ui-portal-renderers.tsx`).
 *
 * Property order is the positional argument order in A2UI Express.
 */

const dynamicString = (description: string) => ({ $ref: "common_types.json#/$defs/DynamicString", description });
const dynamicNumber = (description: string) => ({ $ref: "common_types.json#/$defs/DynamicNumber", description });
const dynamicBoolean = (description: string) => ({ $ref: "common_types.json#/$defs/DynamicBoolean", description });
const dynamicValue = (description: string) => ({ $ref: "common_types.json#/$defs/DynamicValue", description });
const dynamicStringList = (description: string) => ({ $ref: "common_types.json#/$defs/DynamicStringList", description });
const choice = (values: readonly string[], description: string, defaultValue: string) => ({
  type: "string",
  enum: [...values],
  description,
  default: defaultValue
});
const weight = { $ref: "#/$defs/Weight" };

function component(name: string, properties: Record<string, unknown>, required: string[]) {
  return {
    type: "object",
    properties: { component: { const: name }, ...properties, weight },
    required: ["component", ...required]
  };
}

export const PORTAL_TONES = ["neutral", "info", "success", "warning", "danger", "brand"] as const;
export const PORTAL_CHART_TYPES = ["bar", "hbar", "line", "area", "pie", "donut"] as const;
export const PORTAL_STEP_STATUSES = ["done", "current", "todo", "warning", "error"] as const;
export const PORTAL_LIKELIHOODS = ["high", "medium", "low"] as const;

/**
 * Icon names the renderer draws (lucide icons it bundles), usable in `Icon`
 * and `Highlights`. The A2UI basic catalog's Material names are accepted too
 * (`MATERIAL_ICON_ALIASES`), so cards written for the standard catalog keep
 * their icons.
 */
export const PORTAL_ICON_NAMES = [
  // network, devices, infrastructure
  "radio-tower", "antenna", "wifi", "signal", "satellite", "bluetooth", "server", "cpu", "hard-drive", "network",
  "router", "cable", "plug", "power", "zap", "battery", "monitor", "tv", "smartphone", "laptop",
  "headphones", "mic", "camera", "video", "image", "music", "printer", "database", "cloud", "box",
  "boxes", "package", "workflow", "git-branch", "code", "terminal", "bug", "settings", "cog", "wrench",
  "ruler", "calculator", "gauge", "activity", "thermometer",
  // time and place
  "clock", "timer", "hourglass", "history", "calendar", "globe", "map", "map-pin", "house", "building",
  "factory", "store", "landmark",
  // people and communication
  "user", "users", "circle-user", "headset", "message", "mail", "phone", "send", "share", "bell",
  "bell-off", "handshake", "smile", "frown", "thumbs-up", "thumbs-down",
  // business and money
  "dollar", "coins", "wallet", "credit-card", "receipt", "percent", "piggy-bank", "cart", "tag", "gift",
  "scale", "chart", "trending-up", "trending-down", "target", "flag", "award", "medal", "trophy",
  // knowledge and safety
  "book", "bookmark", "graduation-cap", "file", "folder", "clipboard", "paperclip", "lightbulb", "brain", "bot",
  "sparkles", "eye", "eye-off", "search", "filter", "list", "grid", "layers", "shield", "shield-check",
  "lock", "lock-open", "key",
  // status and actions
  "check", "circle-check", "circle-x", "x", "alert", "info", "help", "plus", "minus", "pencil",
  "trash", "download", "upload", "refresh", "external-link", "link", "arrow-left", "arrow-right", "arrow-up", "arrow-down",
  "menu", "more-vertical", "more-horizontal", "star", "star-half", "star-off", "heart", "heart-off",
  // media controls
  "play", "pause", "stop", "rewind", "fast-forward", "skip-back", "skip-forward", "volume", "volume-1", "volume-2", "volume-x",
  // life, transport, nature
  "car", "bus", "train", "plane", "ship", "bike", "truck", "rocket", "stethoscope", "coffee",
  "utensils", "bed", "gamepad", "leaf", "sprout", "mountain", "waves", "sun", "moon", "cloud-rain",
  "snowflake", "droplet", "wind", "flame", "umbrella"
] as const;

/** The A2UI basic catalog's (Material) icon names and the icon each draws. */
export const MATERIAL_ICON_ALIASES: Record<string, (typeof PORTAL_ICON_NAMES)[number]> = {
  accountCircle: "circle-user", add: "plus", arrowBack: "arrow-left", arrowForward: "arrow-right", attachFile: "paperclip",
  calendarToday: "calendar", call: "phone", camera: "camera", check: "check", close: "x", delete: "trash",
  download: "download", edit: "pencil", event: "calendar", error: "circle-x", fastForward: "fast-forward",
  favorite: "heart", favoriteOff: "heart-off", folder: "folder", help: "help", home: "house", info: "info",
  locationOn: "map-pin", lock: "lock", lockOpen: "lock-open", mail: "mail", menu: "menu", moreVert: "more-vertical",
  moreHoriz: "more-horizontal", notificationsOff: "bell-off", notifications: "bell", pause: "pause", payment: "credit-card",
  person: "user", phone: "phone", photo: "image", play: "play", print: "printer", refresh: "refresh", rewind: "rewind",
  search: "search", send: "send", settings: "settings", share: "share", shoppingCart: "cart", skipNext: "skip-forward",
  skipPrevious: "skip-back", star: "star", starHalf: "star-half", starOff: "star-off", stop: "stop", upload: "upload",
  visibility: "eye", visibilityOff: "eye-off", volumeDown: "volume-1", volumeMute: "volume", volumeOff: "volume-x",
  volumeUp: "volume-2", warning: "alert"
};

/** Resolves an icon name (lucide or Material, any case) to a portal icon name, or null. */
export function portalIconName(raw: unknown): (typeof PORTAL_ICON_NAMES)[number] | null {
  if (typeof raw !== "string") return null;
  const name = raw.trim();
  if (MATERIAL_ICON_ALIASES[name]) return MATERIAL_ICON_ALIASES[name];
  const kebab = name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").replace(/[_\s]+/g, "-").toLowerCase();
  return (PORTAL_ICON_NAMES as readonly string[]).includes(kebab) ? (kebab as (typeof PORTAL_ICON_NAMES)[number]) : null;
}

export const PORTAL_A2UI_COMPONENTS = {
  Table: component(
    "Table",
    {
      columns: dynamicStringList("Column headers."),
      rows: dynamicValue(
        "Rows as an array of arrays, each holding the cell values in column order (strings or numbers). A cell may use inline Markdown such as **bold**. Numeric cells are right-aligned."
      ),
      caption: dynamicString("Optional note shown under the table, such as the data source or date."),
      highlight: dynamicString("Optional: the row whose first cell equals this text is emphasised."),
      highlightLabel: dynamicString("Optional short label on the emphasised row, in your own words (a pick, the best value, the current setting…); without it the row is only emphasised.")
    },
    ["columns", "rows"]
  ),
  Chart: component(
    "Chart",
    {
      type: choice(
        PORTAL_CHART_TYPES,
        "bar: vertical bars to compare categories; hbar: horizontal bars for rankings or long labels; line / area: change over an ordered x axis such as time; pie / donut: parts of one whole (at most 6 slices).",
        "bar"
      ),
      data: dynamicValue(
        "Array of objects. `label` is the category or x value and every other numeric key is one series, for example [{label: \"1月\", 收入: 12, 成本: 8}, {label: \"2月\", 收入: 15, 成本: 9}]. At most 4 series and 24 points; pie and donut use the first series only."
      ),
      title: dynamicString("Optional chart title naming what is measured."),
      unit: dynamicString("Optional unit appended to values, such as \"%\", \"ms\" or \"万元\".")
    },
    ["type", "data"]
  ),
  Metric: component(
    "Metric",
    {
      label: dynamicString("What is measured."),
      value: dynamicString("The headline value with its unit, such as \"98.6%\" or \"1.2 Gbps\"."),
      delta: dynamicString("Optional change or comparison, such as \"+12% 环比\"."),
      tone: choice(["positive", "negative", "neutral"], "Whether the delta is good, bad or neutral for the user (higher latency is negative).", "neutral"),
      caption: dynamicString("Optional short context under the value."),
      trend: dynamicValue("Optional array of 5–24 numbers, oldest first, drawn as a small trend line under the value. Only use real data.")
    },
    ["label", "value"]
  ),
  Badge: component(
    "Badge",
    {
      text: dynamicString("Short status or tag text."),
      tone: choice(PORTAL_TONES, "Colour role: success, warning, danger for status; info or brand to highlight; neutral for plain tags.", "neutral")
    },
    ["text"]
  ),
  Progress: component(
    "Progress",
    {
      label: dynamicString("What is progressing or being measured."),
      value: dynamicNumber("Current value."),
      max: dynamicNumber("Value that fills the bar; defaults to 100."),
      tone: choice(PORTAL_TONES, "Bar colour role; brand by default.", "brand"),
      caption: dynamicString("Optional text shown on the right, such as \"72 / 100\"; defaults to the percentage.")
    },
    ["label", "value"]
  ),
  Callout: component(
    "Callout",
    {
      text: dynamicString("The message, in Markdown."),
      tone: choice(PORTAL_TONES, "info for notes, success for confirmations, warning for risks or caveats, danger for errors or must-not-do, brand for a key takeaway.", "info"),
      title: dynamicString("Optional bold heading.")
    },
    ["text"]
  ),
  Timeline: component(
    "Timeline",
    {
      items: dynamicValue(
        "Array of steps or events in order: [{title, detail?, time?, status?, statusLabel?}]. `status` is one of done, current, todo, warning, error; omit it for a plain chronology. `statusLabel` replaces the status word shown. `detail` may use Markdown."
      )
    },
    ["items"]
  ),
  KeyValue: component(
    "KeyValue",
    {
      items: dynamicValue("Array of {label, value} pairs in display order; a value may use inline Markdown."),
      columns: { type: "integer", minimum: 1, maximum: 2, description: "1 or 2: lay the pairs out in one or two columns; use 2 for many short pairs.", default: 1 }
    },
    ["items"]
  ),
  CodeBlock: component(
    "CodeBlock",
    {
      code: dynamicString("The code, command or configuration text."),
      language: dynamicString("Optional language label, such as \"bash\" or \"json\"."),
      title: dynamicString("Optional caption above the code.")
    },
    ["code"]
  ),
  Summary: component(
    "Summary",
    {
      headline: dynamicString("The answer in one line, in inline Markdown: the verdict, recommendation or key result, such as \"**可以**，最多直连 4 台 RRU\"."),
      detail: dynamicString("Optional one or two sentences of context or the main condition."),
      tone: choice(PORTAL_TONES, "brand for a plain answer or recommendation; success for yes / healthy; warning for \"yes, but\" or partial; danger for no / not supported.", "brand"),
      tags: dynamicStringList("Optional short tags shown under the headline, such as the product, version or scope the answer applies to.")
    },
    ["headline"]
  ),
  Compare: component(
    "Compare",
    {
      items: dynamicValue(
        "2–4 options side by side: [{name, tag?, badge?, summary?, specs?: [{label, value}], pros?: [string], cons?: [string]}]. `badge` is a short label on the option's corner, in your words. Give every item the same spec labels in the same order so rows line up; values may use inline Markdown."
      ),
      recommend: dynamicString("Optional: the `name` of the option to emphasise."),
      title: dynamicString("Optional heading for the comparison."),
      recommendLabel: dynamicString("Optional label on the emphasised option, in your words (for example why it is the pick); without it only an icon marks it.")
    },
    ["items"]
  ),
  Checklist: component(
    "Checklist",
    {
      items: dynamicValue("Items the user works through and ticks off: [{title, detail?, critical?, tag?}]. `critical: true` marks a must-pass item; `tag` is a short label of your own shown beside the title instead. `detail` may use inline Markdown (commands in `code`)."),
      title: dynamicString("Optional heading, such as \"切换前检查\".")
    },
    ["items"]
  ),
  Diagnosis: component(
    "Diagnosis",
    {
      items: dynamicValue(
        "Possible causes, most likely first: [{cause, likelihood: high|medium|low, likelihoodLabel?, check?, fix?}]. `check` says how to confirm it and `fix` what to do; both may use Markdown. `likelihoodLabel` replaces the likelihood word shown. The user expands each cause."
      ),
      title: dynamicString("Optional heading, such as the symptom being diagnosed."),
      checkLabel: dynamicString("Optional heading over each `check`, in your words."),
      fixLabel: dynamicString("Optional heading over each `fix`, in your words.")
    },
    ["items"]
  ),
  Highlights: component(
    "Highlights",
    {
      items: dynamicValue(
        "2–9 parallel points shown as icon tiles: [{title, detail?, icon?, tone?}]. Use for key ideas, features, impacts or principles that are not a sequence. `icon` is any name from the Icon list."
      ),
      columns: { type: "integer", minimum: 1, maximum: 3, description: "Tiles per row on a wide screen: 1, 2 or 3; defaults to 2 (3 for short tiles).", default: 2 }
    },
    ["items"]
  ),
  Figure: component(
    "Figure",
    {
      src: dynamicString("An image: a path from the knowledge base or this conversation's files (exactly as in a Markdown image) or an https URL."),
      caption: dynamicString("Short caption saying what the image shows; the user can click the image to enlarge it.")
    },
    ["src"]
  ),
  Calculator: component(
    "Calculator",
    {
      inputs: dynamicValue(
        "Parameters the user can change, in display order: [{key, label, value, unit?, min?, max?, step?, options?: [{label, value}]}]. `key` is a short identifier (letters, digits, _) used in formulas; `value` is the default (use the user's numbers). With min and max the input is a slider; with options it is a segmented choice."
      ),
      outputs: dynamicValue(
        "Results recomputed live in the browser: [{key, label, formula, unit?, precision?, primary?, hint?}]. `formula` uses input keys and earlier output keys, numbers, + - * / ^ %, comparisons, and the functions abs sqrt cbrt exp ln log log10 log2 pow min max floor ceil round(x, digits) clamp sin cos tan atan (degrees) db undb dbm2mw mw2dbm if(cond, a, b). Mark the main result `primary: true`."
      ),
      title: dynamicString("Optional heading naming what is calculated."),
      note: dynamicString("Method and assumptions in Markdown: the model or standard the formulas follow and what they leave out."),
      sweep: dynamicValue("Optional chart of one output across one input's range: {input, output, from?, to?, points?}; from/to default to the input's min/max.")
    },
    ["inputs", "outputs"]
  ),
  Icon: component(
    "Icon",
    {
      name: {
        description: `The icon: one of ${PORTAL_ICON_NAMES.join(", ")} (A2UI's Material names such as accountCircle or locationOn work too); or {svgPath: "<24×24 SVG path data>"}; or a data binding.`,
        oneOf: [
          { type: "string" },
          { type: "object", properties: { svgPath: { $ref: "common_types.json#/$defs/DynamicString" } }, required: ["svgPath"], additionalProperties: false },
          { $ref: "common_types.json#/$defs/DataBinding" }
        ]
      },
      tone: choice([...PORTAL_TONES, "inherit"], "Colour role; inherit (the default) takes the surrounding text colour.", "inherit"),
      size: { type: "number", minimum: 12, maximum: 64, description: "Size in px; defaults to 18.", default: 18 }
    },
    ["name"]
  ),
  Image: component(
    "Image",
    {
      url: dynamicString("The image: an https URL, or a path from the knowledge base or this conversation's files (as in a Markdown image)."),
      description: dynamicString("Accessibility text for the image."),
      fit: choice(["contain", "cover", "fill", "none", "scaleDown"], "How the image fills its box (CSS object-fit).", "cover"),
      variant: choice(
        ["icon", "avatar", "smallFeature", "mediumFeature", "largeFeature", "header"],
        "icon 24 px; avatar a 40 px circle; smallFeature a 100 px thumbnail; mediumFeature (default) full width; largeFeature up to 400 px tall; header a 200 px banner.",
        "mediumFeature"
      )
    },
    ["url"]
  ),
  Video: component(
    "Video",
    {
      url: dynamicString("A video file (https URL or knowledge-base / conversation path). A YouTube, Bilibili or other video page URL is shown as a link that opens in a new tab."),
      posterUrl: dynamicString("Optional image shown before the video plays.")
    },
    ["url"]
  ),
  AudioPlayer: component(
    "AudioPlayer",
    {
      url: dynamicString("An audio file (https URL or knowledge-base / conversation path)."),
      description: dynamicString("Optional title or summary of the audio.")
    },
    ["url"]
  ),
  Collapsible: component(
    "Collapsible",
    {
      title: dynamicString("The always-visible summary line."),
      child: { $ref: "common_types.json#/$defs/Child", description: "The content shown when expanded." },
      open: dynamicBoolean("Start expanded; defaults to false.")
    },
    ["title", "child"]
  )
} as const;

export type PortalA2uiComponentName = keyof typeof PORTAL_A2UI_COMPONENTS;

export const PORTAL_A2UI_COMPONENT_NAMES = Object.keys(PORTAL_A2UI_COMPONENTS) as PortalA2uiComponentName[];

export const PORTAL_A2UI_CATALOG_ID = "urn:agent-studio:a2ui:portal-catalog:v1";

export function portalComponentsCatalogDocument() {
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: PORTAL_A2UI_CATALOG_ID,
    catalogId: PORTAL_A2UI_CATALOG_ID,
    protocolVersion: "1.0",
    components: PORTAL_A2UI_COMPONENTS,
    functions: {},
    $defs: {
      Weight: {
        type: "number",
        description: "The relative weight of this component within a Row or Column, like CSS flex-grow. Only for direct children of a Row or Column."
      }
    }
  };
}
