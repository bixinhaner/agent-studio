import { describe, expect, it } from "vitest";
import { A2UI_SKILL_EXAMPLES } from "./a2ui-skill";
import { a2uiBlockToMarkdown, replaceA2uiBlocksWithMarkdown } from "./a2ui-plain-text";

describe("A2UI cards as copied Markdown", () => {
  it("turns tables, timelines, metrics and callouts into Markdown and drops buttons", () => {
    const [choice, debug, kpi] = A2UI_SKILL_EXAMPLES;
    const choiceText = a2uiBlockToMarkdown(choice.code);
    expect(choiceText).toContain("| 方案 | 下行峰值 | 单站成本 | 适合 |");
    expect(choiceText).toContain("| **4T4R** | ≈ 1.2 Gbps | 高约 35% | 高话务、容量为主 |");
    expect(choiceText).toContain("> 若站点上行受限");
    expect(choiceText).not.toContain("出配置");
    const debugText = a2uiBlockToMarkdown(debug.code);
    expect(debugText).toContain("1. [进行中] **看告警**：OMC 中筛选");
    expect(debugText).toContain("```bash\nping -c 100 <MME地址>\n```");
    const kpiText = a2uiBlockToMarkdown(kpi.code);
    expect(kpiText).toContain("- **接通率**：99.2%（+0.3%）");
    expect(kpiText).toContain("| 第3周 | 0.51 | 1.4 |");
  });

  it("resolves template lists and keeps the reply text around the card", () => {
    const reply = `结论：选 Pro。\n\n<a2ui>\nsurface("p")\n$/plans = [{name: "Lite"}, {name: "Pro"}]\nroot = Card(List(_template($/plans, item)))\nitem = Text(formatString("套餐 \${name}"))\n</a2ui>\n\n如需开通请告诉我。`;
    expect(replaceA2uiBlocksWithMarkdown(reply)).toBe("结论：选 Pro。\n\n套餐 Lite\n\n套餐 Pro\n\n如需开通请告诉我。");
  });

  it("drops a card that does not compile", () => {
    expect(replaceA2uiBlocksWithMarkdown("前文\n<a2ui>\nroot = Card(\n</a2ui>\n后文")).toBe("前文\n\n后文");
  });
});
