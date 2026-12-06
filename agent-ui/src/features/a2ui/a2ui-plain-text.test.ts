import { describe, expect, it } from "vitest";
import { A2UI_SKILL_EXAMPLES } from "./a2ui-skill";
import { a2uiBlockToMarkdown, replaceA2uiBlocksWithMarkdown } from "./a2ui-plain-text";

describe("A2UI cards as copied Markdown", () => {
  const pattern = (title: string) => A2UI_SKILL_EXAMPLES.find((example) => example.title === title)!.code;

  it("turns every component into readable Markdown and drops inputs and buttons", () => {
    const verdict = a2uiBlockToMarkdown(pattern("A verdict and the numbers behind it"));
    expect(verdict).toContain("**最多直连 4 台 RRU**");
    expect(verdict).toContain("- **前传光口**：4 个 10GE SFP+");
    expect(verdict).toContain("- **未给出**：典型功耗");

    const choice = a2uiBlockToMarkdown(pattern("Choosing between options"));
    expect(choice).toContain("|  | 2T2R | 4T4R（推荐） |");
    expect(choice).toContain("| 下行峰值 | ≈ 600 Mbps | ≈ 1.2 Gbps |");
    expect(choice).toContain("  - ✗ 功耗和重量更高");

    const diagnosis = a2uiBlockToMarkdown(pattern("Why something fails"));
    expect(diagnosis).toContain("1. **TR-069 ACS 地址或端口错误**（可能性高）");
    expect(diagnosis).toContain("   - 怎么处理：放通对应端口。");

    const checks = a2uiBlockToMarkdown(pattern("Checks to work through"));
    expect(checks).toContain("- [ ] 确认维护窗口（关键）：切换会造成 OMC 短暂中断。");
    expect(checks).toContain("> 出现双主时立即停止演练");

    const calc = a2uiBlockToMarkdown(pattern("Calculating or estimating"));
    expect(calc).toContain("- 发射功率：43 dBm");
    expect(calc).toContain("- 估算覆盖半径 = `10 ^ ((mapl - 32.45 - 20 * log10(f)) / (10 * n))`（km）");

    const kpi = a2uiBlockToMarkdown(pattern("Numbers over time or by category"));
    expect(kpi).toContain("- **接通率**：99.2%（+0.3%）");
    expect(kpi).toContain("| 第3周 | 0.51 | 1.4 |");

    const tabs = a2uiBlockToMarkdown(pattern("One topic, several angles"));
    expect(tabs).toContain("**演进**");
    expect(tabs).toContain("- **全球无缝覆盖**");

    expect(a2uiBlockToMarkdown(pattern("A device and its specs"))).toContain("（图：Nova 233 前面板）");
    expect(a2uiBlockToMarkdown(pattern("The user decides the next step"))).not.toContain("出方案");
  });

  it("resolves template lists and keeps the reply text around the card", () => {
    const reply = `结论：选 Pro。\n\n<a2ui>\nsurface("p")\n$/plans = [{name: "Lite"}, {name: "Pro"}]\nroot = Card(List(_template($/plans, item)))\nitem = Text(formatString("套餐 \${name}"))\n</a2ui>\n\n如需开通请告诉我。`;
    expect(replaceA2uiBlocksWithMarkdown(reply)).toBe("结论：选 Pro。\n\n套餐 Lite\n\n套餐 Pro\n\n如需开通请告诉我。");
  });

  it("drops a card that does not compile", () => {
    expect(replaceA2uiBlocksWithMarkdown("前文\n<a2ui>\nroot = Card(\n</a2ui>\n后文")).toBe("前文\n\n后文");
  });
});
