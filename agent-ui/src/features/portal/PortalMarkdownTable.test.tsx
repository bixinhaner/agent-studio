import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import ReactMarkdown from "react-markdown";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MARKDOWN_REMARK_PLUGINS } from "../markdown/markdown-rendering";
import { tableToCsv } from "../a2ui/a2ui-table-export";
import { PortalMarkdownTable, readTableGrid } from "./PortalMarkdownTable";

function Answer(props: { text: string }) {
  return (
    <ReactMarkdown remarkPlugins={MARKDOWN_REMARK_PLUGINS} components={{ table: PortalMarkdownTable as never }}>
      {props.text}
    </ReactMarkdown>
  );
}

const ZH_TABLE = "| 型号 | 功率 | 文档 |\n| --- | ---: | --- |\n| **Nova246** | 2×10 W | [手册](https://example.com/nova.pdf) |\n| Nova233 | 2×5 W | — |";

describe("portal Markdown tables", () => {
  afterEach(cleanup);
  it("reads the shown table, keeping link addresses, for copy and CSV", () => {
    const { container } = render(<Answer text={ZH_TABLE} />);
    const grid = readTableGrid(container.querySelector("table")!);
    expect(grid).toEqual({
      columns: ["型号", "功率", "文档"],
      rows: [
        ["Nova246", "2×10 W", "手册 (https://example.com/nova.pdf)"],
        ["Nova233", "2×5 W", "—"]
      ],
      width: 3
    });
    expect(tableToCsv(grid).split("\r\n")[0]).toBe("型号,功率,文档");
  });

  it("offers the card table's tools in the table's own language", async () => {
    render(<Answer text={ZH_TABLE} />);
    expect(await screen.findByRole("button", { name: /复制表格/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /下载 CSV/ })).toBeTruthy();
    cleanup();
    render(<Answer text={"| Model | Power |\n| --- | --- |\n| Nova246 | 2x10 W |"} />);
    await waitFor(() => expect(screen.getByRole("button", { name: /Copy table/ })).toBeTruthy());
  });

  it("copies tab-separated text", async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<Answer text={ZH_TABLE} />);
    fireEvent.click(await screen.findByRole("button", { name: /复制表格/ }));
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    expect(writeText.mock.calls[0][0]).toContain("型号\t功率\t文档");
    expect(await screen.findByRole("button", { name: /已复制/ })).toBeTruthy();
  });
});
