import { describe, expect, it } from "vitest";
import { expandA2uiBlocks, splitA2uiBlocks, stripA2uiBlocks } from "./a2ui-markdown";
import { preprocessAssistantMarkdown } from "../portal/assistant-preview-paths";
import { plainTextPreview } from "../../lib/formatters";

const BLOCK = `<a2ui>
surface("plans")
$/plans = [{name: "Lite"}]
root = Card(Text("### 套餐"))
</a2ui>`;

describe("A2UI blocks in assistant markdown", () => {
  it("rewrites a closed block into an a2ui fence and keeps the surrounding prose", () => {
    const output = expandA2uiBlocks(`先看对比：\n${BLOCK}\n以上供参考。`);
    expect(output).toBe(
      '先看对比：\n\n~~~a2ui\nsurface("plans")\n$/plans = [{name: "Lite"}]\nroot = Card(Text("### 套餐"))\n~~~\n\n以上供参考。'
    );
  });

  it("marks a block whose closing tag has not streamed in yet as pending", () => {
    const output = expandA2uiBlocks('说明\n<a2ui>\nsurface("x")\nroot = Card(');
    expect(output).toBe('说明\n\n~~~a2uipending\nsurface("x")\nroot = Card(\n~~~\n\n');
  });

  it("leaves tags inside code fences alone", () => {
    const text = "示例：\n```\n<a2ui>\nroot = Text(\"x\")\n</a2ui>\n```\n";
    expect(expandA2uiBlocks(text)).toBe(text);
    expect(splitA2uiBlocks(text)).toEqual([{ type: "text", text }]);
  });

  it("uses a fence longer than any tilde run inside the block", () => {
    const output = expandA2uiBlocks('<a2ui>\nroot = Text("~~~~ 波浪")\n</a2ui>');
    expect(output.startsWith("~~~~~a2ui\n")).toBe(true);
  });

  it("handles single-line blocks and text after the closing tag", () => {
    expect(splitA2uiBlocks('<a2ui>root = Text("a")</a2ui> 尾巴')).toEqual([
      { type: "a2ui", code: 'root = Text("a")', complete: true },
      { type: "text", text: "尾巴" }
    ]);
  });

  it("is a no-op for answers without A2UI", () => {
    const text = "普通回答，提到 <a2ui 标签但不是块。";
    expect(expandA2uiBlocks(text)).toBe(text);
    expect(preprocessAssistantMarkdown("$x$ 公式")).toBe(preprocessAssistantMarkdown("$x$ 公式"));
  });

  it("protects data bindings from later markdown rewrites in the portal preprocessor", () => {
    const output = preprocessAssistantMarkdown(BLOCK);
    expect(output).toContain('$/plans = [{name: "Lite"}]');
    expect(output).toContain("~~~a2ui\n");
  });

  it("strips blocks from plain-text surfaces", () => {
    expect(stripA2uiBlocks(`前\n${BLOCK}\n后`)).toBe("前\n后");
    expect(stripA2uiBlocks(`前\n${BLOCK}\n后`, "[交互卡片]")).toBe("前\n[交互卡片]\n后");
    expect(plainTextPreview(`前 ${BLOCK} 后`)).toBe("前 后");
    expect(plainTextPreview('前 <a2ui> surface("x") root = Ca')).toBe("前");
  });
});

describe("streaming the opening tag", () => {
  it("never shows a partly arrived <a2ui> line as text", () => {
    for (const partial of ["<", "<a", "<a2", "<a2u", "<a2ui"]) {
      expect(expandA2uiBlocks(`结论如下。\n\n${partial}`)).toBe("结论如下。\n\n");
    }
    expect(expandA2uiBlocks("结论如下。\n\n<a2ui>\nsurface(\"s\")")).toContain("~~~a2uipending");
  });

  it("keeps a < that is part of ordinary text", () => {
    expect(expandA2uiBlocks("延迟 <a")).toBe("延迟 <a");
    expect(expandA2uiBlocks("a <b> c\n<abc")).toBe("a <b> c\n<abc");
  });
});
