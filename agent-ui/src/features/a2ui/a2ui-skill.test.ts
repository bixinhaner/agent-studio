import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { A2UI_SKILL_EXAMPLES, buildA2uiSkillMarkdown } from "./a2ui-skill";
import { compileA2uiBlock } from "./a2ui-compiler";
import { splitA2uiBlocks } from "./a2ui-markdown";

const uiRoot = path.resolve(__dirname, "..", "..", "..");
const skillRoot = path.resolve(uiRoot, "..", "agent-api", "runtime-skills", "a2ui");
const version = (name: string) =>
  JSON.parse(fs.readFileSync(path.join(uiRoot, "node_modules", name, "package.json"), "utf8")).version as string;

describe("runtime-skills/a2ui", () => {
  const versions = { agent: version("@a2ui/agent"), webCore: version("@a2ui/web_core") };

  it("SKILL.md matches the installed @a2ui packages and the pruned catalog (run npm run build:a2ui-skill)", () => {
    const committed = fs.readFileSync(path.join(skillRoot, "SKILL.md"), "utf8");
    expect(committed).toBe(buildA2uiSkillMarkdown(versions));
  });

  it("the validator bundle was built from the same package versions", () => {
    const head = fs.readFileSync(path.join(skillRoot, "scripts", "validate-a2ui.mjs"), "utf8").slice(0, 400);
    expect(head).toContain(`@a2ui/agent ${versions.agent}`);
    expect(head).toContain(`@a2ui/web_core ${versions.webCore}`);
  });

  it("every example card in the skill compiles", () => {
    const markdown = buildA2uiSkillMarkdown(versions);
    const examples = [...markdown.matchAll(/```\n(<a2ui>[\s\S]*?<\/a2ui>)\n```/g)].map((match) => match[1]);
    expect(examples.length).toBe(A2UI_SKILL_EXAMPLES.length);
    for (const example of examples) {
      const block = splitA2uiBlocks(example).find((segment) => segment.type === "a2ui");
      expect(block?.type).toBe("a2ui");
      if (block?.type !== "a2ui") continue;
      const result = compileA2uiBlock(block.code, true);
      expect(result, block.code.split("\n")[0]).toMatchObject({ ok: true });
    }
  });
});
