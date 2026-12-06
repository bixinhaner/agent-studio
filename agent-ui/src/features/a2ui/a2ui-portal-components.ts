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

/** Icon names `Highlights` accepts (lucide icons the renderer bundles). */
export const PORTAL_ICON_NAMES = [
  "radio-tower", "wifi", "signal", "satellite", "server", "cpu", "hard-drive", "network", "router", "cable",
  "zap", "battery", "gauge", "clock", "timer", "calendar", "shield", "shield-check", "lock", "key",
  "users", "user", "building", "factory", "globe", "map", "map-pin", "smartphone", "laptop", "car",
  "plane", "truck", "house", "heart", "stethoscope", "graduation-cap", "book", "lightbulb", "rocket", "trending-up",
  "trending-down", "chart", "dollar", "coins", "piggy-bank", "landmark", "scale", "settings", "wrench", "bug",
  "search", "file", "database", "cloud", "activity", "thermometer", "leaf", "brain", "bot", "eye",
  "layers", "target", "flag", "alert", "check", "code", "terminal", "package", "cart", "message",
  "phone", "video", "camera", "gamepad", "award", "handshake", "sparkles"
] as const;

export const PORTAL_A2UI_COMPONENTS = {
  Table: component(
    "Table",
    {
      columns: dynamicStringList("Column headers."),
      rows: dynamicValue(
        "Rows as an array of arrays, each holding the cell values in column order (strings or numbers). A cell may use inline Markdown such as **bold**. Numeric cells are right-aligned."
      ),
      caption: dynamicString("Optional note shown under the table, such as the data source or date."),
      highlight: dynamicString("Optional: the row whose first cell equals this text is emphasised, for example the recommended option.")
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
        "Array of steps or events in order: [{title, detail?, time?, status?}]. `status` is one of done, current, todo, warning, error; omit it for a plain chronology. `detail` may use Markdown."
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
        "2–4 options side by side: [{name, tag?, summary?, specs?: [{label, value}], pros?: [string], cons?: [string]}]. Give every item the same spec labels in the same order so rows line up; values may use inline Markdown."
      ),
      recommend: dynamicString("Optional: the `name` of the recommended option; it is highlighted."),
      title: dynamicString("Optional heading for the comparison.")
    },
    ["items"]
  ),
  Checklist: component(
    "Checklist",
    {
      items: dynamicValue("Items the user works through and ticks off: [{title, detail?, critical?}]. `critical: true` marks a must-pass item. `detail` may use inline Markdown (commands in `code`)."),
      title: dynamicString("Optional heading, such as \"切换前检查\".")
    },
    ["items"]
  ),
  Diagnosis: component(
    "Diagnosis",
    {
      items: dynamicValue(
        "Possible causes, most likely first: [{cause, likelihood: high|medium|low, check?, fix?}]. `check` says how to confirm it and `fix` what to do; both may use Markdown. The user expands each cause."
      ),
      title: dynamicString("Optional heading, such as the symptom being diagnosed.")
    },
    ["items"]
  ),
  Highlights: component(
    "Highlights",
    {
      items: dynamicValue(
        `2–9 parallel points shown as icon tiles: [{title, detail?, icon?, tone?}]. Use for key ideas, features, impacts or principles that are not a sequence. \`icon\` is one of: ${PORTAL_ICON_NAMES.join(", ")}.`
      ),
      columns: { type: "integer", minimum: 1, maximum: 3, description: "Tiles per row on a wide screen: 1, 2 or 3; defaults to 2 (3 for short tiles).", default: 2 }
    },
    ["items"]
  ),
  Figure: component(
    "Figure",
    {
      src: dynamicString("Path of an image from the knowledge base or this conversation's files, exactly as you would put it in a Markdown image. Web URLs are not shown."),
      caption: dynamicString("Short caption saying what the image shows.")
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
