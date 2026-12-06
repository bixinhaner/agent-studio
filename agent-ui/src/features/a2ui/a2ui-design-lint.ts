import { buildCalculatorModel } from "./a2ui-formula";
import { portalIconName } from "./a2ui-portal-components";
import { resolve } from "./a2ui-plain-text";
import { hasEscapedLineBreak } from "./a2ui-text";
import { CALCULATE_WORDS, CHECK_WORDS, displayWidth, lexiconPattern, numberWithUnitPattern, OPTION_WORDS } from "./a2ui-lint-lexicon";
import { textLeaves, textPropertyKey, textRenderingOf, type A2uiComponentNode } from "./a2ui-text-rendering";

/**
 * Design checks for a compiled card, run by the validator the model calls
 * before answering. Errors are things that would render wrong (a formula that
 * does not evaluate, a web image); hints point at the habits that make every
 * card look alike, so the model reconsiders the form instead of copying one.
 */

export type DesignFinding = { level: "error" | "hint"; message: string };

type Node = Record<string, unknown> & { id: string; component: string };

const NUMBER_WITH_UNIT = numberWithUnitPattern();
const CHECK = lexiconPattern(CHECK_WORDS);
const OPTION_HEADER = lexiconPattern(OPTION_WORDS);
const CALCULATE = lexiconPattern(CALCULATE_WORDS);
/** Inline Markdown that a plain-text property would print as raw symbols: links, bold, inline code. */
const INLINE_MARKDOWN = /\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|`[^`]+`/;
/** Prose longer than this (CJK counted double) belongs outside the card. */
const LONG_TEXT_WIDTH = 520;

function str(value: unknown): string {
  if (value === undefined || value === null) return "";
  return typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
}

function textOf(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(textOf);
  if (value && typeof value === "object") return Object.values(value as Record<string, unknown>).flatMap(textOf);
  return [];
}

function childIds(node: Node | undefined): string[] {
  if (!node) return [];
  const ids: string[] = [];
  for (const key of ["child", "content"]) if (typeof node[key] === "string") ids.push(node[key] as string);
  if (Array.isArray(node.children)) ids.push(...node.children.filter((child): child is string => typeof child === "string"));
  return ids;
}

export function lintA2uiSurface(components: Node[], dataModel: unknown): DesignFinding[] {
  const findings: DesignFinding[] = [];
  const hint = (message: string) => findings.push({ level: "hint", message });
  const error = (message: string) => findings.push({ level: "error", message });
  const byId = new Map(components.map((component) => [component.id, component]));
  const props = (node: Node) => resolve(node, { data: dataModel, item: undefined }) as Record<string, unknown>;
  const types = new Set(components.map((component) => component.component));
  const count = (type: string) => components.filter((component) => component.component === type).length;

  for (const node of components) {
    const p = props(node);
    switch (node.component) {
      case "Calculator": {
        const model = buildCalculatorModel(p.inputs, p.outputs, p.sweep);
        model.errors.forEach((message) => error(`Calculator ${node.id}: ${message}`));
        if (!model.outputs.some((output) => output.primary) && model.outputs.length > 1) {
          hint(`Calculator ${node.id}: mark the main result with primary: true so it stands out.`);
        }
        if (!str(p.note)) hint(`Calculator ${node.id}: add a note with the method or standard the formulas follow and what they leave out.`);
        break;
      }
      case "Figure":
      case "Image":
      case "Video":
      case "AudioPlayer": {
        const src = str(node.component === "Figure" ? p.src : p.url).trim();
        if (src && !/^https?:\/\//i.test(src) && (/^[a-z][a-z0-9+.-]*:/i.test(src) && !/^(file|data:image\/)/i.test(src) || src.startsWith("//"))) {
          error(`${node.component} ${node.id}: "${src.slice(0, 60)}" cannot be shown; use an https URL or a knowledge-base / conversation file path.`);
        }
        break;
      }
      case "Icon": {
        const name = p.name;
        if (typeof name === "string" && !portalIconName(name)) hint(`Icon ${node.id}: unknown icon "${name}" shows as a dashed circle; pick a name from the Icon list.`);
        break;
      }
      case "Highlights": {
        const items = Array.isArray(p.items) ? p.items : [];
        const unknown = items
          .map((item) => str((item as Record<string, unknown>)?.icon))
          .filter((icon) => icon && !portalIconName(icon));
        if (unknown.length) hint(`Highlights ${node.id}: unknown icon(s) ${[...new Set(unknown)].join(", ")} show as a sparkle; pick from the icon list.`);
        if (items.length === 1) hint(`Highlights ${node.id}: one tile is not a set of points; use Summary or Text.`);
        break;
      }
      case "Compare": {
        const items = Array.isArray(p.items) ? (p.items as Record<string, unknown>[]) : [];
        if (items.length < 2) hint(`Compare ${node.id}: needs 2–4 options; for one item use KeyValue.`);
        if (items.length > 4) hint(`Compare ${node.id}: more than 4 options do not fit side by side; use a Table.`);
        const recommend = str(p.recommend).trim();
        if (recommend && !items.some((item) => str(item?.name).trim() === recommend)) {
          hint(`Compare ${node.id}: recommend "${recommend}" matches no item name, so nothing is highlighted.`);
        }
        break;
      }
      case "Table": {
        const columns = Array.isArray(p.columns) ? p.columns : [];
        const rows = Array.isArray(p.rows) ? p.rows : [];
        if (rows.length <= 2 && columns.length <= 2) hint(`Table ${node.id}: a ${rows.length}-row, ${columns.length}-column table reads better as KeyValue.`);
        if (rows.length >= 2 && rows.length <= 4 && columns.length >= 3 && OPTION_HEADER.test(str(columns[0]))) {
          hint(`Table ${node.id}: this compares ${rows.length} options; Compare shows them side by side with a recommendation and pros/cons. Keep the Table only for many attributes.`);
        }
        break;
      }
      case "Timeline": {
        const items = Array.isArray(p.items) ? (p.items as Record<string, unknown>[]) : [];
        const plain = items.every((item) => !item?.status && !item?.time);
        const checks = items.filter((item) => CHECK.test(str(item?.title))).length;
        if (items.length >= 3 && plain && checks >= Math.ceil(items.length / 2)) {
          hint(`Timeline ${node.id}: these are checks the user ticks off; Checklist lets them do that (critical: true for must-pass items).`);
        }
        break;
      }
      case "Text": {
        const value = str(p.text);
        if (!value.trimStart().startsWith("#") && displayWidth(value) > LONG_TEXT_WIDTH) {
          hint(`Text ${node.id}: ${value.length} characters of prose inside the card; shorten it, split it into components, or move it to the Markdown around the card.`);
        }
        break;
      }
    }
  }

  // Markdown in a property the renderer prints as-is shows up as raw symbols.
  const ids = new Set(components.map((component) => component.id));
  for (const node of components) {
    const resolved = { ...props(node), id: node.id, component: node.component } as A2uiComponentNode;
    const raw = new Set<string>();
    for (const leaf of textLeaves(resolved, ids)) {
      const key = textPropertyKey(resolved, leaf.path);
      if (textRenderingOf(key) === "plain" && INLINE_MARKDOWN.test(leaf.value)) raw.add(key.replace(/^[^.]+\./, ""));
    }
    if (raw.size) {
      error(`${node.component} ${node.id}: ${[...raw].join(", ")} ${raw.size > 1 ? "show" : "shows"} text as-is, so the Markdown in it appears as raw symbols (links, ** or backticks). Remove the Markdown there, or move the linked or bold text into a property or Text that renders Markdown.`);
    }
  }

  const escaped = components.filter((component) => component.component !== "CodeBlock" && textOf(props(component)).some(hasEscapedLineBreak));
  if (escaped.length) {
    hint(`${escaped.map((component) => component.id).join(", ")}: a string contains a literal \\n (double-escaped). Write a single \\n inside the quotes for a line break.`);
  }

  if (count("Callout") > 1) hint(`${count("Callout")} Callouts: keep one for the real caveat; fold the rest into the components they qualify.`);

  const structural = ["Table", "Chart", "Metric", "Timeline", "KeyValue", "Compare", "Checklist", "Diagnosis", "Highlights", "Calculator", "Summary", "CodeBlock", "Progress", "Figure", "TextField", "ChoicePicker", "Tabs", "List", "Image", "Video", "AudioPlayer", "Modal", "Slider"];
  if (!structural.some((type) => types.has(type))) hint("The card has only Text and Callouts; it adds little over Markdown. Use the component that fits the content's shape, or drop the card.");

  const numberMentions = components
    .filter((component) => ["Text", "KeyValue", "Callout", "Timeline"].includes(component.component))
    .flatMap((component) => textOf(props(component)))
    .join(" ")
    .match(NUMBER_WITH_UNIT);
  if ((numberMentions?.length ?? 0) >= 3 && !["Metric", "Summary", "Calculator", "Chart", "Compare", "Progress"].some((type) => types.has(type))) {
    hint(`The card states ${numberMentions!.length} figures (${numberMentions!.slice(0, 3).join(", ")}…) inside text; if the answer turns on them, lead with a Summary or a Row of Metric tiles.`);
  }

  const askedToCalculate = components.some((component) => component.component === "Button" && CALCULATE.test(JSON.stringify(component)));
  if (askedToCalculate && types.has("TextField") && !types.has("Calculator")) {
    hint("The form only collects numbers to send back for a calculation; if you know the formula, a Calculator computes it live in the card instead.");
  }

  // The layout the model falls back to: (Card >) Column > […, info Callout].
  let column = byId.get("root");
  while (column?.component === "Card") column = byId.get(childIds(column)[0] ?? "");
  const sections = column?.component === "Column" ? childIds(column) : [];
  const last = byId.get(sections[sections.length - 1] ?? "");
  if (last?.component === "Callout" && ["info", "neutral", undefined].includes(str(props(last).tone) || undefined)) {
    hint("The card ends with an info Callout, the most repeated ending. Keep it only if it is a real caveat (then tone warning); put the takeaway in a Summary at the top instead.");
  }
  if (sections.length > 8) hint(`${sections.length} top-level sections; group secondary parts in Tabs or Collapsible.`);

  return findings;
}
