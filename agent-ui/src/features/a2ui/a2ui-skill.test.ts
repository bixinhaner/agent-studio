import fs from "node:fs";
import path from "node:path";
import { MessageProcessor } from "@a2ui/web_core";
import { describe, expect, it } from "vitest";
import { readOfficialA2uiExamples } from "../../../scripts/a2ui-skill/official-examples";
import { a2uiCompileCatalog, a2uiMissingBasicComponents } from "./a2ui-catalog";
import { compileA2uiBlock } from "./a2ui-compiler";
import { buildA2uiGalleryMarkdown } from "./a2ui-gallery";
import { splitA2uiBlocks } from "./a2ui-markdown";
import { A2UI_SKILL_EXAMPLES, A2UI_SKILL_TECHNIQUES, buildA2uiSkillMarkdown } from "./a2ui-skill";

const uiRoot = path.resolve(__dirname, "..", "..", "..");
const skillRoot = path.resolve(uiRoot, "..", "agent-api", "runtime-skills", "a2ui");
const version = (name: string) =>
  JSON.parse(fs.readFileSync(path.join(uiRoot, "node_modules", name, "package.json"), "utf8")).version as string;

/** Compiles every <a2ui> block in a Markdown file and runs the renderer's schema checks on it. */
function expectBlocksRender(markdown: string): number {
  const examples = [...markdown.matchAll(/```\n(<a2ui>[\s\S]*?<\/a2ui>)\n```/g)].map((match) => match[1]);
  for (const example of examples) {
    const block = splitA2uiBlocks(example).find((segment) => segment.type === "a2ui");
    expect(block?.type).toBe("a2ui");
    if (block?.type !== "a2ui") continue;
    const label = block.code.split("\n")[0];
    const result = compileA2uiBlock(block.code, true);
    expect(result, label).toMatchObject({ ok: true });
    if (!result.ok) continue;
    const processor = new MessageProcessor([a2uiCompileCatalog() as never], () => {});
    expect(processor.processMessagesWithErrors(result.messages as never), label).toEqual([]);
  }
  return examples.length;
}

describe("runtime-skills/a2ui", () => {
  const versions = { agent: version("@a2ui/agent"), webCore: version("@a2ui/web_core") };

  it("SKILL.md matches the installed @a2ui packages and the catalog (run npm run build:a2ui-skill)", () => {
    const committed = fs.readFileSync(path.join(skillRoot, "SKILL.md"), "utf8");
    expect(committed).toBe(buildA2uiSkillMarkdown(versions));
  });

  it("the gallery matches the examples shipped with the installed @a2ui/web_core", () => {
    const committed = fs.readFileSync(path.join(skillRoot, "references", "a2ui-gallery.md"), "utf8");
    expect(committed).toBe(buildA2uiGalleryMarkdown(readOfficialA2uiExamples(uiRoot), versions.webCore));
  });

  it("the validator bundle was built from the same package versions", () => {
    const head = fs.readFileSync(path.join(skillRoot, "scripts", "validate-a2ui.mjs"), "utf8").slice(0, 400);
    expect(head).toContain(`@a2ui/agent ${versions.agent}`);
    expect(head).toContain(`@a2ui/web_core ${versions.webCore}`);
  });

  it("the portal catalog covers every A2UI basic component", () => {
    expect(a2uiMissingBasicComponents()).toEqual([]);
  });

  it("every technique and pattern in the skill compiles and passes the renderer's checks", () => {
    const count = expectBlocksRender(buildA2uiSkillMarkdown(versions));
    expect(count).toBe(A2UI_SKILL_EXAMPLES.length + A2UI_SKILL_TECHNIQUES.length);
  });

  it("every gallery card compiles and passes the renderer's checks", () => {
    const count = expectBlocksRender(buildA2uiGalleryMarkdown(readOfficialA2uiExamples(uiRoot), versions.webCore));
    expect(count).toBe(readOfficialA2uiExamples(uiRoot).length);
  });
});
