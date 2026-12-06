import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MessageProcessor } from "@a2ui/web_core";
import { a2uiCompileCatalog, createA2uiExpressFormat } from "../../src/features/a2ui/a2ui-catalog";
import { lintA2uiSurface } from "../../src/features/a2ui/a2ui-design-lint";
import { A2UI_TEXT_RENDERING } from "../../src/features/a2ui/a2ui-text-rendering";

/**
 * Validates A2UI Express before it goes into a portal reply.
 * Usage: node validate-a2ui.mjs <file>   or   node validate-a2ui.mjs - < reply.txt
 * Input is either a whole reply containing <a2ui>…</a2ui> blocks or one block's body.
 *
 * node validate-a2ui.mjs --describe Name [Name…] prints, for components or
 * functions, their full property notes, how their text renders and worked
 * examples, read from the skill's references/ folder.
 */
function readInput(): string {
  const target = process.argv[2];
  if (!target || target === "-") return fs.readFileSync(0, "utf8");
  return fs.readFileSync(target, "utf8");
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function blocksOf(text: string): string[] {
  if (!text.includes("<a2ui>")) return [text];
  const blocks: string[] = [];
  const pattern = /<a2ui>([\s\S]*?)(<\/a2ui>|$)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    if (!match[2]) throw new Error("Missing closing </a2ui> tag.");
    blocks.push(match[1]);
  }
  return blocks;
}

const referencesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "references");

function readReference(name: string): string {
  try {
    return fs.readFileSync(path.join(referencesDir, name), "utf8");
  } catch {
    return "";
  }
}

/** `• Name(…)` entries of the full contract with their notes. */
function contractEntries(): Map<string, string> {
  const entries = new Map<string, string>();
  const contract = readReference("a2ui-contract.md");
  for (const chunk of contract.split("\n• ").slice(1)) {
    const text = chunk.split(/\n(?=## )/)[0].trimEnd();
    const name = /^@?([A-Za-z]+)\(/.exec(text)?.[1];
    if (name) entries.set(name, `• ${text}`);
  }
  return entries;
}

/** Example sections (### headings with an <a2ui> block) from techniques, patterns and the gallery, in that order. */
function exampleSections(): Array<{ source: string; title: string; text: string }> {
  const sections: Array<{ source: string; title: string; text: string }> = [];
  for (const file of ["a2ui-techniques.md", "a2ui-patterns.md", "a2ui-gallery.md"]) {
    for (const chunk of readReference(file).split(/\n(?=### )/).slice(1)) {
      if (!chunk.includes("<a2ui>")) continue;
      sections.push({ source: file, title: chunk.split("\n")[0].replace(/^### /, ""), text: chunk.trim() });
    }
  }
  return sections;
}

function describe(names: string[]): number {
  const entries = contractEntries();
  if (!entries.size) {
    console.error("ERROR: references/a2ui-contract.md is missing next to this script.");
    return 1;
  }
  const examples = exampleSections();
  let failed = 0;
  for (const raw of names) {
    const name = raw.replace(/^@/, "").replace(/\(.*$/, "");
    const entry = entries.get(name) ?? [...entries].find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1];
    if (!entry) {
      failed += 1;
      console.log(`## ${raw}\n\nNo component or function of that name. Known: ${[...entries.keys()].join(", ")}\n`);
      continue;
    }
    const canonical = /^• @?([A-Za-z]+)/.exec(entry)![1];
    const out = [`## ${canonical}`, "", entry];
    const rendering = Object.entries(A2UI_TEXT_RENDERING).filter(([key]) => key.startsWith(`${canonical}.`) || key.startsWith(`${canonical}(`));
    if (rendering.length) {
      const markdown = rendering.filter(([, mode]) => mode === "markdown").map(([key]) => key.slice(key.indexOf(".") + 1));
      const plain = rendering.filter(([, mode]) => mode !== "markdown").map(([key]) => key.replace(`${canonical}.`, ""));
      out.push("", `Text: ${markdown.length ? `inline Markdown renders in ${markdown.join(", ")}` : "no property renders Markdown"}${plain.length ? `; shown as typed: ${plain.join(", ")}` : ""}.`);
    }
    const pattern = new RegExp(`(^|[^A-Za-z@])@?${canonical}\\(`, "m");
    const picked = examples
      .filter((example) => pattern.test(example.text.slice(example.text.indexOf("<a2ui>"))))
      .sort((a, b) => (a.source === b.source ? a.text.length - b.text.length : 0))
      .slice(0, 2);
    for (const example of picked) out.push("", `Example — ${example.title} (${example.source}):`, "", example.text.slice(example.text.indexOf("\n") + 1).trim());
    if (!picked.length) out.push("", "No worked example uses it yet; the signature and notes above are complete.");
    console.log(`${out.join("\n")}\n`);
  }
  return failed ? 1 : 0;
}

function main(): number {
  const describeAt = process.argv.indexOf("--describe");
  if (describeAt >= 0) {
    const names = process.argv.slice(describeAt + 1).flatMap((arg) => arg.split(",")).map((arg) => arg.trim()).filter(Boolean);
    if (!names.length) {
      console.error("Usage: node validate-a2ui.mjs --describe Name [Name…]");
      return 1;
    }
    return describe(names);
  }
  const text = readInput();
  const parser = createA2uiExpressFormat().createParser();
  let blocks: string[];
  try {
    blocks = blocksOf(text);
  } catch (error) {
    console.error(`ERROR: ${errorText(error)}`);
    return 1;
  }
  let failed = 0;
  blocks.forEach((block, index) => {
    try {
      const messages = parser.compile(block.trim(), true) as Array<Record<string, any>>;
      const components = messages.flatMap((message) => message.createSurface?.components ?? message.updateComponents?.components ?? []);
      const types = [...new Set(components.map((component: { component: string }) => component.component))];
      const findings = messages.flatMap((message) =>
        message.createSurface ? lintA2uiSurface(message.createSurface.components ?? [], message.createSurface.dataModel ?? {}) : []
      );
      // The renderer validates every component against its schema again; run
      // the same check so a block that compiles but would not render fails here.
      const processor = new MessageProcessor([a2uiCompileCatalog() as never], () => {});
      const renderErrors = processor.processMessagesWithErrors(messages as never).map(
        (entry) => (entry as { error?: { message?: string } }).error?.message ?? JSON.stringify(entry)
      );
      const errors = [...renderErrors.map((message) => ({ level: "error" as const, message })), ...findings.filter((finding) => finding.level === "error")];
      const hints = findings.filter((finding) => finding.level === "hint");
      if (errors.length) {
        failed += 1;
        errors.forEach((finding) => console.error(`ERROR block ${index + 1}: ${finding.message}`));
      } else {
        console.log(`OK block ${index + 1}: ${messages.length} message(s), ${components.length} component(s) [${types.join(", ")}]`);
      }
      hints.forEach((finding) => console.log(`DESIGN HINT block ${index + 1}: ${finding.message}`));
      if (hints.length) console.log("Apply the hints that fit this content (they are not errors); ignore any that do not.");
    } catch (error) {
      failed += 1;
      console.error(`ERROR block ${index + 1}: ${errorText(error)}`);
    }
  });
  return failed ? 1 : 0;
}

process.exitCode = main();
