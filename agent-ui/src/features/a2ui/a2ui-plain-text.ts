import { A2UI_CHROME, a2uiCardLanguage, type A2uiChromeLanguage } from "./a2ui-chrome";
import { compileA2uiBlock } from "./a2ui-compiler";
import { splitA2uiBlocks } from "./a2ui-markdown";
import { fixEscapedLineBreaks } from "./a2ui-text";

/*
 * Plain Markdown for copying a reply: every A2UI card becomes the text,
 * tables and lists it shows, so a pasted answer keeps its content instead of
 * the card source. Inputs and buttons are left out; they only work in the
 * portal.
 */

type Node = Record<string, unknown> & { id: string; component: string };
export type Scope = { data: unknown; item: unknown };

const MAX_DEPTH = 24;

export function pointer(root: unknown, path: string): unknown {
  let current = root;
  for (const part of path.split("/").filter(Boolean)) {
    if (current === null || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[part.replace(/~1/g, "/").replace(/~0/g, "~")];
  }
  return current;
}

export function resolve(value: unknown, scope: Scope): unknown {
  if (Array.isArray(value)) return value.map((entry) => resolve(entry, scope));
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const path = typeof record["@path"] === "string" ? record["@path"] : typeof record.path === "string" && Object.keys(record).length === 1 ? record.path : undefined;
    if (path !== undefined) return path.startsWith("/") ? pointer(scope.data, path) : pointer(scope.item, path);
    if ("@call" in record || "call" in record) {
      const args = record.args as Record<string, unknown> | undefined;
      const template = typeof args?.value === "string" ? args.value : "";
      return template.replace(/\$\{([^}]+)\}/g, (_, expression: string) => {
        const resolved = expression.startsWith("/") ? pointer(scope.data, expression) : pointer(scope.item, expression);
        return resolved === undefined ? "" : String(resolved);
      });
    }
    return Object.fromEntries(Object.entries(record).map(([key, entry]) => [key, resolve(entry, scope)]));
  }
  return value;
}

function str(value: unknown): string {
  if (value === undefined || value === null) return "";
  return typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value) : JSON.stringify(value);
}

function cell(value: unknown): string {
  return str(value).replace(/\|/g, "\\|").replace(/\n/g, " ");
}

function markdownTable(columns: string[], rows: unknown[][]): string {
  const width = Math.max(columns.length, ...rows.map((row) => row.length), 1);
  const header = Array.from({ length: width }, (_, index) => cell(columns[index] ?? ""));
  return [
    `| ${header.join(" | ")} |`,
    `| ${header.map(() => "---").join(" | ")} |`,
    ...rows.map((row) => `| ${Array.from({ length: width }, (_, index) => cell(row[index])).join(" | ")} |`)
  ].join("\n");
}

function asRecords(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object" && !Array.isArray(entry)) : [];
}

function childIds(children: unknown): { ids: string[]; template?: { componentId: string; path: string } } {
  if (Array.isArray(children)) return { ids: children.filter((child): child is string => typeof child === "string") };
  const template = children as { componentId?: unknown; path?: unknown } | undefined;
  if (template && typeof template.componentId === "string" && typeof template.path === "string") {
    return { ids: [], template: { componentId: template.componentId, path: template.path } };
  }
  return { ids: [] };
}

function renderSurface(components: Node[], data: unknown, language: A2uiChromeLanguage = "zh"): string {
  const c = A2UI_CHROME[language];
  const zh = language === "zh";
  // Punctuation follows the card's language: "标签：值（注）" or "Label: value (note)".
  const colon = zh ? "：" : ": ";
  const paren = (value: string) => (zh ? `（${value}）` : ` (${value})`);
  const statusLabel: Record<string, string> = { done: c.stepDone, current: c.stepCurrent, todo: c.stepTodo, warning: c.stepWarning, error: c.stepError };
  const likelihoodLabel: Record<string, string> = { high: c.likelihoodHigh, medium: c.likelihoodMedium, low: c.likelihoodLow };
  const byId = new Map(components.map((component) => [component.id, component]));

  const renderId = (id: string, scope: Scope, depth: number): string => {
    const node = byId.get(id);
    return node && depth < MAX_DEPTH ? renderNode(node, scope, depth + 1) : "";
  };

  const renderChildren = (children: unknown, scope: Scope, depth: number, separator: string): string => {
    const { ids, template } = childIds(children);
    if (template) {
      const items = template.path.startsWith("/") ? pointer(scope.data, template.path) : pointer(scope.item, template.path);
      return (Array.isArray(items) ? items : [])
        .map((item) => renderId(template.componentId, { data: scope.data, item }, depth))
        .filter(Boolean)
        .join(separator);
    }
    return ids.map((child) => renderId(child, scope, depth)).filter(Boolean).join(separator);
  };

  const renderNode = (node: Node, scope: Scope, depth: number): string => {
    const props = resolve(node, scope) as Record<string, unknown>;
    switch (node.component) {
      case "Text":
        return fixEscapedLineBreaks(str(props.text));
      case "Card":
      case "Modal":
        return renderId(str(props.child ?? props.content), scope, depth);
      case "Column":
      case "List":
        return renderChildren(node.children, scope, depth, "\n\n");
      case "Row": {
        const parts = renderChildren(node.children, scope, depth, "\u0000").split("\u0000").filter(Boolean);
        return parts.some((part) => part.includes("\n")) ? parts.join("\n\n") : parts.join(" · ");
      }
      case "Tabs":
        return asRecords(node.tabs)
          .map((tab) => `**${str(resolve(tab.title, scope))}**\n\n${renderId(str(tab.child), scope, depth)}`)
          .join("\n\n");
      case "Collapsible":
        return `**${str(props.title)}**\n\n${renderId(str(props.child), scope, depth)}`;
      case "Divider":
        return "---";
      case "Table": {
        const columns = (Array.isArray(props.columns) ? props.columns : []).map(str);
        const rows = (Array.isArray(props.rows) ? props.rows : []).map((row) =>
          Array.isArray(row) ? row : columns.length ? columns.map((column) => (row as Record<string, unknown>)?.[column]) : Object.values(row ?? {})
        );
        const caption = str(props.caption);
        const highlight = str(props.highlight).trim();
        const label = str(props.highlightLabel).trim();
        const marked = highlight && label
          ? rows.map((row) => (str(row[0]).replace(/\*/g, "").trim() === highlight.replace(/\*/g, "") ? [`${str(row[0])}${paren(label)}`, ...row.slice(1)] : row))
          : rows;
        return `${markdownTable(columns, marked)}${caption ? `\n\n${caption}` : ""}`;
      }
      case "Chart": {
        const rows = asRecords(props.data);
        const keys = [...new Set(rows.flatMap((row) => Object.keys(row).filter((key) => key !== "label")))];
        const unit = str(props.unit);
        const title = str(props.title);
        const table = markdownTable(
          ["", ...keys.map((key) => (unit ? `${key} (${unit})` : key))],
          rows.map((row) => [row.label, ...keys.map((key) => row[key])])
        );
        return title ? `**${title}**\n\n${table}` : table;
      }
      case "Metric": {
        const delta = str(props.delta);
        const caption = str(props.caption);
        return `- **${str(props.label)}**${colon}${str(props.value)}${delta ? paren(delta) : ""}${caption ? ` ${caption}` : ""}`;
      }
      case "Badge":
        return `【${str(props.text)}】`;
      case "Progress": {
        const value = Number(props.value) || 0;
        const max = Number(props.max) || 100;
        return `- ${str(props.label)}${colon}${str(props.caption) || `${Math.round((value / max) * 100)}%`}`;
      }
      case "Callout": {
        const title = str(props.title);
        const body = str(props.text);
        return (title ? `**${title}** ${body}` : body)
          .split("\n")
          .map((line) => `> ${line}`)
          .join("\n");
      }
      case "Timeline":
        return asRecords(props.items)
          .map((item, index) => {
            const status = str(item.statusLabel) || statusLabel[str(item.status)];
            const time = str(item.time);
            const detail = str(item.detail);
            return `${index + 1}. ${status ? `[${status}] ` : ""}**${str(item.title)}**${time ? paren(time) : ""}${detail ? `${colon}${detail.replace(/\n/g, " ")}` : ""}`;
          })
          .join("\n");
      case "KeyValue": {
        const items = Array.isArray(props.items)
          ? asRecords(props.items).map((item) => [item.label, item.value] as const)
          : Object.entries((props.items as Record<string, unknown>) ?? {});
        return items.map(([label, value]) => `- **${str(label)}**${colon}${str(value)}`).join("\n");
      }
      case "CodeBlock": {
        const title = str(props.title);
        return `${title ? `${title}\n\n` : ""}\`\`\`${str(props.language)}\n${str(props.code)}\n\`\`\``;
      }
      case "Summary": {
        const detail = str(props.detail);
        const tags = (Array.isArray(props.tags) ? props.tags : []).map(str).filter(Boolean);
        return [`**${str(props.headline).replace(/\*\*/g, "")}**`, detail, tags.length ? tags.map((tag) => `\`${tag}\``).join(" ") : ""].filter(Boolean).join("\n\n");
      }
      case "Compare": {
        const items = asRecords(props.items);
        const recommend = str(props.recommend).trim();
        const labels = [...new Set(items.flatMap((item) => (Array.isArray(item.specs) ? asRecords(item.specs).map((spec) => str(spec.label)) : Object.keys((item.specs as Record<string, unknown>) ?? {}))))];
        const specValue = (item: Record<string, unknown>, label: string) =>
          Array.isArray(item.specs) ? asRecords(item.specs).find((spec) => str(spec.label) === label)?.value : (item.specs as Record<string, unknown> | undefined)?.[label];
        const name = (item: Record<string, unknown>) => {
          const badge = str(item.badge).trim() || (recommend && str(item.name).trim() === recommend ? str(props.recommendLabel).trim() || c.recommended : "");
          return `${str(item.name)}${badge ? paren(badge) : ""}`;
        };
        const title = str(props.title);
        const table = labels.length ? markdownTable(["", ...items.map(name)], labels.map((label) => [label, ...items.map((item) => specValue(item, label))])) : "";
        const points = items
          .map((item) => {
            const pros = (Array.isArray(item.pros) ? item.pros : []).map((point) => `  - ✓ ${str(point)}`);
            const cons = (Array.isArray(item.cons) ? item.cons : []).map((point) => `  - ✗ ${str(point)}`);
            const summary = str(item.summary);
            return pros.length || cons.length || summary ? [`- **${name(item)}**${summary ? `${colon}${summary}` : ""}`, ...pros, ...cons].join("\n") : "";
          })
          .filter(Boolean)
          .join("\n");
        return [title ? `**${title}**` : "", table, points].filter(Boolean).join("\n\n");
      }
      case "Checklist": {
        const title = str(props.title);
        const items = (Array.isArray(props.items) ? props.items : []).map((item) => (typeof item === "string" ? { title: item } : (item as Record<string, unknown>)));
        const lines = items.map((item) => {
          const tag = str(item.tag).trim() || (item.critical === true ? c.critical : "");
          return `- [ ] ${str(item.title)}${tag ? paren(tag) : ""}${str(item.detail) ? `${colon}${str(item.detail)}` : ""}`;
        });
        return [title ? `**${title}**` : "", lines.join("\n")].filter(Boolean).join("\n\n");
      }
      case "Diagnosis": {
        const title = str(props.title);
        const checkLabel = str(props.checkLabel) || c.howToCheck;
        const fixLabel = str(props.fixLabel) || c.howToFix;
        const lines = asRecords(props.items).map((item, index) => {
          const likelihood = str(item.likelihoodLabel) || likelihoodLabel[str(item.likelihood)] || c.likelihoodMedium;
          const parts = [`${index + 1}. **${str(item.cause ?? item.title)}**${paren(likelihood)}`];
          if (str(item.check)) parts.push(`   - ${checkLabel}${colon}${str(item.check).replace(/\n/g, " ")}`);
          if (str(item.fix)) parts.push(`   - ${fixLabel}${colon}${str(item.fix).replace(/\n/g, " ")}`);
          return parts.join("\n");
        });
        return [title ? `**${title}**` : "", lines.join("\n")].filter(Boolean).join("\n\n");
      }
      case "Highlights":
        return (Array.isArray(props.items) ? props.items : [])
          .map((item) => (typeof item === "string" ? { title: item } : (item as Record<string, unknown>)))
          .map((item) => `- **${str(item.title)}**${str(item.detail) ? `${colon}${str(item.detail)}` : ""}`)
          .join("\n");
      case "Figure":
        return str(props.caption) ? paren(`${c.figure}${colon}${str(props.caption)}`).trim() : "";
      case "Image": {
        const url = str(props.url);
        const label = str(props.description);
        if (/^https?:\/\//i.test(url) && !["icon", "avatar"].includes(str(props.variant))) return `![${label}](${url})`;
        return label ? paren(`${c.figure}${colon}${label}`).trim() : "";
      }
      case "Video":
      case "AudioPlayer": {
        const url = str(props.url);
        const label = str(props.description) || (node.component === "Video" ? c.video : c.audio);
        return /^https?:\/\//i.test(url) ? `[${label}](${url})` : paren(label).trim();
      }
      case "Calculator": {
        const title = str(props.title);
        const inputs = asRecords(props.inputs).map((input) => `- ${str(input.label || input.key)}${colon}${str(input.value)}${str(input.unit) ? ` ${str(input.unit)}` : ""}`);
        const outputs = asRecords(props.outputs).map((output) => `- ${str(output.label || output.key)} = \`${str(output.formula)}\`${str(output.unit) ? paren(str(output.unit)) : ""}`);
        const note = str(props.note);
        return [title ? `**${title}**` : "", inputs.join("\n"), outputs.join("\n"), note].filter(Boolean).join("\n\n");
      }
      default:
        // Buttons and inputs only work inside the portal.
        return "";
    }
  };

  return byId.has("root") ? renderId("root", { data, item: undefined }, 0) : "";
}

/** Markdown for one A2UI block, or "" when it does not compile. */
export function a2uiBlockToMarkdown(code: string): string {
  const compiled = compileA2uiBlock(code, true);
  if (!compiled.ok) return "";
  const language = a2uiCardLanguage(code);
  return compiled.messages
    .map((message) => {
      const create = (message as { createSurface?: { components?: Node[]; dataModel?: unknown } }).createSurface;
      return create?.components ? renderSurface(create.components, create.dataModel ?? {}, language) : "";
    })
    .filter(Boolean)
    .join("\n\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** A reply's text with each A2UI card replaced by its Markdown content. */
export function replaceA2uiBlocksWithMarkdown(text: string): string {
  return splitA2uiBlocks(text)
    .map((segment) => {
      if (segment.type === "text") return segment.text;
      const markdown = a2uiBlockToMarkdown(segment.code);
      return markdown ? `\n${markdown}\n` : "\n";
    })
    .join("")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
