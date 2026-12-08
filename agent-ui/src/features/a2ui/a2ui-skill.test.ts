import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { MessageProcessor } from "@a2ui/web_core";
import { describe, expect, it } from "vitest";
import { readOfficialA2uiExamples } from "../../../scripts/a2ui-skill/official-examples";
import { a2uiCompileCatalog, a2uiMissingBasicComponents } from "./a2ui-catalog";
import { compileA2uiBlock } from "./a2ui-compiler";
import { buildA2uiGalleryMarkdown } from "./a2ui-gallery";
import { splitA2uiBlocks } from "./a2ui-markdown";
import { PORTAL_A2UI_COMPONENT_NAMES } from "./a2ui-portal-components";
import { A2UI_SKILL_EXAMPLES, A2UI_SKILL_TECHNIQUES, buildA2uiCompactReference, buildA2uiContractMarkdown, buildA2uiPatternsMarkdown, buildA2uiSkillMarkdown, buildA2uiTechniquesMarkdown } from "./a2ui-skill";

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

  it("the references match the catalog (run npm run build:a2ui-skill)", () => {
    const ref = (name: string) => fs.readFileSync(path.join(skillRoot, "references", name), "utf8");
    expect(ref("a2ui-patterns.md")).toBe(buildA2uiPatternsMarkdown());
    expect(ref("a2ui-techniques.md")).toBe(buildA2uiTechniquesMarkdown());
    expect(ref("a2ui-contract.md")).toBe(buildA2uiContractMarkdown(versions));
    expect(ref("a2ui-compact.md")).toBe(buildA2uiCompactReference());
  });

  it("the compact reference lists every component and function in about 2k tokens", () => {
    const compact = buildA2uiCompactReference();
    const cjk = (compact.match(/[\u3000-\u9fff\uff00-\uffef]/g) ?? []).length;
    expect((compact.length - cjk) / 3.6 + cjk * 1.2).toBeLessThan(2600);
    const documented = new Set([...compact.matchAll(/^• ([A-Za-z]+)\(/gm)].map((match) => match[1]));
    for (const name of PORTAL_A2UI_COMPONENT_NAMES) expect(documented, name).toContain(name);
    expect(compact).toContain("Diagnosis(items, title?, checkLabel?, fixLabel?) — items: [{cause, likelihood: high|medium|low");
    expect(compact).toContain("KeyValue(items, columns? (static)) — items: [{label, value}]");
    expect(compact).toContain("formatCurrency(value, currency");
    expect(compact).not.toMatch(/Use it whenever|by default|equally fine/);
  });

  it("SKILL.md documents every component and function in one read of about 9k tokens", () => {
    const markdown = buildA2uiSkillMarkdown(versions);
    // Same rough estimate as agent-api's a2uiSkillTokenEstimate (conservative against o200k: 9.2k real for 35 KB).
    const cjk = (markdown.match(/[\u3000-\u9fff\uff00-\uffef]/g) ?? []).length;
    expect((markdown.length - cjk) / 3.6 + cjk * 1.2).toBeLessThan(9000);
    const documented = new Set([...markdown.matchAll(/^• ([A-Za-z]+)\(/gm)].map((match) => match[1]));
    for (const name of PORTAL_A2UI_COMPONENT_NAMES) expect(documented, name).toContain(name);
    for (const name of ["Card", "Column", "Row", "List", "Tabs", "Modal", "Button", "TextField", "ChoicePicker", "Slider", "formatString", "openUrl"]) {
      expect(documented, name).toContain(name);
    }
    // Property notes sit under each signature, so no lookup is needed before writing.
    expect(markdown).toContain("  - recommendLabel: ");
    expect(markdown).not.toContain("Shape → form");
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

  it("every technique and pattern compiles and passes the renderer's checks", () => {
    expect(expectBlocksRender(buildA2uiTechniquesMarkdown())).toBe(A2UI_SKILL_TECHNIQUES.length);
    expect(expectBlocksRender(buildA2uiPatternsMarkdown())).toBe(A2UI_SKILL_EXAMPLES.length);
  });

  it("every gallery card compiles and passes the renderer's checks", () => {
    const count = expectBlocksRender(buildA2uiGalleryMarkdown(readOfficialA2uiExamples(uiRoot), versions.webCore));
    expect(count).toBe(readOfficialA2uiExamples(uiRoot).length);
  });

  it("the validator describes components and functions from the references, with examples", () => {
    const run = (...args: string[]) => {
      try {
        return { code: 0, out: execFileSync(process.execPath, [path.join(skillRoot, "scripts", "validate-a2ui.mjs"), ...args], { encoding: "utf8" }) };
      } catch (error) {
        const failure = error as { status: number; stdout: string };
        return { code: failure.status, out: failure.stdout };
      }
    };
    const described = run("--describe", "KeyValue", "formatCurrency");
    expect(described.code).toBe(0);
    expect(described.out).toContain("## KeyValue");
    expect(described.out).toContain("inline Markdown renders in items[].value; shown as typed: items[].label");
    expect(described.out).toContain("## formatCurrency");
    expect(described.out).toMatch(/Example — .*\(a2ui-techniques\.md\)/);
    const unknown = run("--describe", "Marquee");
    expect(unknown.code).toBe(1);
    expect(unknown.out).toContain("Known: ");
  });

  it("every component in SKILL.md's index can be described", () => {
    const index = buildA2uiSkillMarkdown(versions);
    const names = [...index.matchAll(/^• ([A-Za-z]+)\(/gm)].map((match) => match[1]);
    expect(names.length).toBeGreaterThan(40);
    const out = execFileSync(process.execPath, [path.join(skillRoot, "scripts", "validate-a2ui.mjs"), "--describe", ...names], { encoding: "utf8" });
    expect(out).not.toContain("No component or function of that name");
  });
});
