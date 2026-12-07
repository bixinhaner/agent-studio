import { describe, expect, it } from "vitest";
import { a2uiCardLanguage } from "./a2ui-chrome";
import { a2uiFallbackText } from "./a2ui-fallback";
import { plainCell, tableToCsv, tableToHtml, tableToTsv } from "./a2ui-table-export";

describe("a2uiCardLanguage", () => {
  it("follows the words of the card, not ids, paths or commands", () => {
    expect(a2uiCardLanguage('surface("omc-link")\nroot = Text("基站能 ping 通但连不上 OMC，先查 `ACS URL`")')).toBe("zh");
    expect(a2uiCardLanguage('surface("x")\nroot = Text("The BBU supports four RRUs")')).toBe("en");
    expect(a2uiCardLanguage('surface("x")\nroot = Figure("/usr/local/agent-studio/data/knowledge-sets/Docs/a.png", "前面板")')).toBe("zh");
    expect(a2uiCardLanguage('surface("x")\nroot = Text("Gunakan kabel serat untuk backhaul")')).toBe("en");
  });

  it("goes by any Han text while the first string is still streaming", () => {
    expect(a2uiCardLanguage('surface("s")\nroot = Text("正在')).toBe("zh");
    expect(a2uiCardLanguage('surface("s")\nroot = Card(')).toBe("en");
  });
});

describe("table export", () => {
  const grid = { columns: ["站点", "说明"], rows: [["**雅加达**", "见 [手册](https://example.com/m)，含 `cmd`"], ["泗水, 东爪哇", 'say "hi"']], width: 2 };

  it("drops Markdown marks but keeps link targets", () => {
    expect(plainCell("**粗体** 和 `code`")).toBe("粗体 和 code");
    expect(plainCell("[手册](https://example.com/m)")).toBe("手册 (https://example.com/m)");
    expect(plainCell("[a.pdf](</usr/local/x/a.pdf>)")).toBe("a.pdf");
  });

  it("writes TSV for pasting, quoted CSV for download and a real HTML table", () => {
    expect(tableToTsv(grid).split("\n")[1]).toBe("雅加达\t见 手册 (https://example.com/m)，含 cmd");
    expect(tableToCsv(grid).split("\r\n")[2]).toBe('"泗水, 东爪哇","say ""hi"""');
    expect(tableToHtml(grid)).toMatch(/^<table><thead><tr><th>站点<\/th><th>说明<\/th><\/tr><\/thead><tbody><tr><td>雅加达<\/td>/);
  });
});

describe("a2uiFallbackText", () => {
  it("keeps the readable strings in order and leaves out ids, enums and bare paths", () => {
    const code = `surface("broken-card")
root = Column([a, b, c])
a = Callout("切换前**备份配置**", "warning", "注意")
b = Figure("/usr/local/agent-studio/data/x.png", "前面板")
c = CodeBlock(r"""systemctl restart omc""", "bash")`;
    expect(a2uiFallbackText(code)).toBe("切换前**备份配置**\n\n注意\n\n前面板\n\n```\nsystemctl restart omc\n```");
  });
});
