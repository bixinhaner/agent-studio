import { describe, expect, it } from "vitest";
import { fixEscapedLineBreaks } from "./a2ui-text";

describe("fixEscapedLineBreaks", () => {
  it("turns literal \\n into line breaks outside code only", () => {
    expect(fixEscapedLineBreaks("**标题**\\n正文\\n\\n下一段")).toBe("**标题**\n正文\n\n下一段");
    expect(fixEscapedLineBreaks("用 `printf(\"\\n\")` 换行\\n结束")).toBe("用 `printf(\"\\n\")` 换行\n结束");
    expect(fixEscapedLineBreaks("```\na\\nb\n```")).toBe("```\na\\nb\n```");
    expect(fixEscapedLineBreaks("普通文本")).toBe("普通文本");
  });
});
