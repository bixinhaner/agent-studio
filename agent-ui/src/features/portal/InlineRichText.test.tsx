import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { InlineRichText } from "./InlineRichText";

it("formats bold, code and web links and keeps everything else as text", () => {
  const { container } = render(<InlineRichText text={"核对 **字段 `a*b`** 与 `x**y**`，见 [手册](https://e.com/a) 和 [报告](/usr/local/x.md)，2 ** 3 <b>"} />);
  expect(container.querySelector("strong")?.textContent).toBe("字段 `a*b`".replace(/`/g, ""));
  expect([...container.querySelectorAll("code")].map((node) => node.textContent)).toEqual(["a*b", "x**y**"]);
  expect([...container.querySelectorAll("a")].map((node) => node.getAttribute("href"))).toEqual(["https://e.com/a"]);
  expect(container.textContent).toContain("和 报告，2 ** 3 <b>");
});
