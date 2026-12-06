import fs from "node:fs";
import { MessageProcessor } from "@a2ui/web_core";
import { a2uiCompileCatalog, createA2uiExpressFormat } from "../../src/features/a2ui/a2ui-catalog";
import { lintA2uiSurface } from "../../src/features/a2ui/a2ui-design-lint";

/**
 * Validates A2UI Express before it goes into a portal reply.
 * Usage: node validate-a2ui.mjs <file>   or   node validate-a2ui.mjs - < reply.txt
 * Input is either a whole reply containing <a2ui>…</a2ui> blocks or one block's body.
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

function main(): number {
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
