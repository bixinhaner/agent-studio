import { ExpressDecompiler } from "@a2ui/agent";
import { A2UI_PORTAL_CATALOG_ID, a2uiCompileCatalog } from "./a2ui-catalog";

/**
 * references/a2ui-gallery.md: the example cards that ship with the A2UI v1.0
 * basic catalog (@a2ui/web_core), decompiled into A2UI Express for the portal
 * catalog. The skill points the model here for composition ideas (data
 * binding, templates, modals, formatting, media) without putting 40 demos in
 * every prompt. A test compiles and validates every card.
 */
export type A2uiOfficialExample = { file: string; name: string; description?: string; messages: unknown[] };

const BASIC_CATALOG_URL = /https:\/\/a2ui\.org\/specification\/v1_0\/catalogs\/basic\/catalog\.json/g;

type Wire = { components?: Array<Record<string, unknown>> };

/** What an example demonstrates, read from its wire messages. */
function techniquesOf(messages: unknown[]): string[] {
  const json = JSON.stringify(messages);
  const components = (messages as Array<Record<string, Wire>>).flatMap(
    (message) => message.createSurface?.components ?? message.updateComponents?.components ?? []
  );
  const types = new Set(components.map((component) => String(component.component)));
  const found: string[] = [];
  if (/"componentId"\s*:/.test(json)) found.push("list template");
  if (/"@path"\s*:\s*"\//.test(json) && ["TextField", "Slider", "CheckBox", "ChoicePicker", "DateTimeInput"].some((type) => types.has(type))) found.push("two-way binding");
  if (/"@checks"|"checks"\s*:/.test(json)) found.push("checks");
  for (const fn of ["formatString", "formatNumber", "formatCurrency", "formatDate", "pluralize", "openUrl", "@index"]) {
    if (json.includes(`"@call":"${fn}"`) || json.includes(`${fn}(`)) found.push(fn);
  }
  if (/"updateDataModel"|"updateComponents"/.test(json) && (messages as Array<Record<string, unknown>>).filter((message) => message.updateComponents).length > 1) found.push("incremental updates");
  for (const type of ["Modal", "Tabs", "List", "Image", "Icon", "Video", "AudioPlayer", "Divider", "DateTimeInput", "Slider", "ChoicePicker"]) {
    if (types.has(type)) found.push(type);
  }
  return [...new Set(found)];
}

export function buildA2uiGalleryMarkdown(examples: A2uiOfficialExample[], webCoreVersion: string): string {
  const decompiler = new ExpressDecompiler([a2uiCompileCatalog() as never], "1.0");
  const sections = examples.map((example) => {
    const messages = JSON.parse(JSON.stringify(example.messages).replace(BASIC_CATALOG_URL, A2UI_PORTAL_CATALOG_ID));
    const code = decompiler.decompile(messages).replace(/, sendDataModel=true\)/g, ")").trim();
    const techniques = techniquesOf(example.messages);
    return `### ${example.name}

${example.description ?? ""}${techniques.length ? `\nShows: ${techniques.join(", ")}.` : ""}

\`\`\`
<a2ui>
${code}
</a2ui>
\`\`\``;
  });
  return `# A2UI gallery

The example cards that ship with the A2UI v1.0 basic catalog (@a2ui/web_core ${webCoreVersion}), rewritten in A2UI Express for the Agent Studio catalog. Every card here compiles and renders in the portal.

Read them for **techniques**, not looks or content: how inputs bind to the data model and other components read the same path, how a List repeats a template over data, how a Modal keeps detail behind a button, how formatString / formatNumber / formatCurrency / formatDate present values, how Rows, Columns and nested Cards build layouts, how media and icons sit in a row. Their content is English demo data and their image URLs are placeholders: never copy data from here, and prefer Agent Studio's components (Summary, Metric, Compare, Table, Chart…) where they say it better than plain Text.

Search this file for a technique, e.g. \`Shows:.*list template\` or \`Modal(\`.

${sections.join("\n\n")}
`;
}
