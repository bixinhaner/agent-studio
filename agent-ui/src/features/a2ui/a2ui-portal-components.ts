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
