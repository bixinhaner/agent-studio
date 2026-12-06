import { ExpressDecompiler } from "@a2ui/agent";
import { MessageProcessor } from "@a2ui/web_core";
import { a2uiCompileCatalog } from "./a2ui-catalog";
import { compileA2uiBlock } from "./a2ui-compiler";
import { textLeaves, textPropertyKey } from "./a2ui-text-rendering";

/**
 * Probe for how each text property is displayed. Every string a component
 * holds is replaced by a unique Markdown marker (`**pN**`); rendering the
 * result shows, per property, whether Markdown is rendered, printed as-is, or
 * not shown as text at all. Used by a test that keeps A2UI_TEXT_RENDERING in
 * step with the renderers.
 */

type Json = unknown;
type Component = Record<string, Json> & { id: string; component: string };

export type TextProbe = { token: string; key: string };

function setAt(target: Record<string, Json>, path: Array<string | number>, value: Json) {
  let node: any = target;
  for (const part of path.slice(0, -1)) node = node[part];
  node[path[path.length - 1]] = value;
}

/**
 * Replaces each text leaf of the compiled surface with a marker, keeping only
 * replacements the renderer still accepts (an enum value replaced by a marker
 * is rejected, so enums drop out without a list). Returns Express code and
 * the marker → property key map.
 */
export function buildTextProbe(code: string): { code: string; probes: TextProbe[] } {
  const compiled = compileA2uiBlock(code, true);
  if (!compiled.ok) throw new Error(compiled.error);
  const messages = structuredClone(compiled.messages) as Array<Record<string, any>>;
  const create = messages[0].createSurface as { components: Component[] };
  const ids = new Set(create.components.map((component) => component.id));
  const accepts = (candidate: Array<Record<string, any>>) =>
    new MessageProcessor([a2uiCompileCatalog() as never], () => {}).processMessagesWithErrors(candidate as never).length === 0;
  const probes: TextProbe[] = [];
  for (const component of create.components) {
    for (const leaf of textLeaves(component, ids)) {
      const token = `p${probes.length}x`;
      const trial = structuredClone(messages);
      const target = (trial[0].createSurface.components as Component[]).find((item) => item.id === component.id)!;
      setAt(target, leaf.path, `**${token}**`);
      if (!accepts(trial)) continue;
      setAt(component, leaf.path, `**${token}**`);
      probes.push({ token, key: textPropertyKey(component, leaf.path) });
    }
  }
  const decompiled = new ExpressDecompiler([a2uiCompileCatalog() as never], "1.0").decompile(messages as never);
  return { code: decompiled.replace(/, sendDataModel=true\)/g, ")").trim(), probes };
}

/** Text nodes and bold elements under a root, including open shadow roots (Lit components). */
function collect(root: Node, texts: string[], bold: Set<string>) {
  const walk = (node: Node) => {
    if (node.nodeType === 3) texts.push(node.nodeValue ?? "");
    if (node instanceof Element) {
      if (node.tagName === "STRONG" || node.tagName === "B") bold.add((node.textContent ?? "").trim());
      if (node.shadowRoot) walk(node.shadowRoot);
    }
    node.childNodes.forEach(walk);
  };
  walk(root);
}

/**
 * How each probed property shows up in rendered DOM. Text nodes are read one
 * by one: joined text would glue neighbours into false matches.
 */
export function readTextProbe(root: HTMLElement, probes: TextProbe[]): Map<string, "markdown" | "plain" | "hidden"> {
  const texts: string[] = [];
  const bold = new Set<string>();
  collect(root, texts, bold);
  const result = new Map<string, "markdown" | "plain" | "hidden">();
  for (const probe of probes) {
    const seen: "markdown" | "plain" | "hidden" = texts.some((value) => value.includes(`**${probe.token}**`))
      ? "plain"
      : bold.has(probe.token)
        ? "markdown"
        : "hidden";
    const previous = result.get(probe.key);
    if (!previous || previous === "hidden") result.set(probe.key, seen);
  }
  return result;
}
