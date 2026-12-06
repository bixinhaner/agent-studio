import { compileA2uiBlock } from "./a2ui-compiler";
import { splitA2uiBlocks } from "./a2ui-markdown";

/*
 * Plain Markdown for copying a reply: every A2UI card becomes the text,
 * tables and lists it shows, so a pasted answer keeps its content instead of
 * the card source. Inputs and buttons are left out; they only work in the
 * portal.
 */

type Node = Record<string, unknown> & { id: string; component: string };
type Scope = { data: unknown; item: unknown };

const MAX_DEPTH = 24;

function pointer(root: unknown, path: string): unknown {
  let current = root;
  for (const part of path.split("/").filter(Boolean)) {
    if (current === null || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[part.replace(/~1/g, "/").replace(/~0/g, "~")];
  }
  return current;
}

function resolve(value: unknown, scope: Scope): unknown {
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

const STATUS_LABEL: Record<string, string> = { done: "已完成", current: "进行中", todo: "待处理", warning: "需注意", error: "失败" };

function renderSurface(components: Node[], data: unknown): string {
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
        return str(props.text);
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
        return `${markdownTable(columns, rows)}${caption ? `\n\n${caption}` : ""}`;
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
        return `- **${str(props.label)}**：${str(props.value)}${delta ? `（${delta}）` : ""}${caption ? ` ${caption}` : ""}`;
      }
      case "Badge":
        return `【${str(props.text)}】`;
      case "Progress": {
        const value = Number(props.value) || 0;
        const max = Number(props.max) || 100;
        return `- ${str(props.label)}：${str(props.caption) || `${Math.round((value / max) * 100)}%`}`;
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
            const status = STATUS_LABEL[str(item.status)];
            const time = str(item.time);
            const detail = str(item.detail);
            return `${index + 1}. ${status ? `[${status}] ` : ""}**${str(item.title)}**${time ? `（${time}）` : ""}${detail ? `：${detail.replace(/\n/g, " ")}` : ""}`;
          })
          .join("\n");
      case "KeyValue": {
        const items = Array.isArray(props.items)
          ? asRecords(props.items).map((item) => [item.label, item.value] as const)
          : Object.entries((props.items as Record<string, unknown>) ?? {});
        return items.map(([label, value]) => `- **${str(label)}**：${str(value)}`).join("\n");
      }
      case "CodeBlock": {
        const title = str(props.title);
        return `${title ? `${title}\n\n` : ""}\`\`\`${str(props.language)}\n${str(props.code)}\n\`\`\``;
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
  return compiled.messages
    .map((message) => {
      const create = (message as { createSurface?: { components?: Node[]; dataModel?: unknown } }).createSurface;
      return create?.components ? renderSurface(create.components, create.dataModel ?? {}) : "";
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
