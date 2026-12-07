import { describe, expect, it } from "vitest";

import { splitHighlight } from "./WorkspaceSearchSnippet";

describe("splitHighlight", () => {
  it("marks every case-insensitive occurrence and keeps the original casing", () => {
    expect(splitHighlight("Price list: PRICE x", "price")).toEqual([
      { text: "Price", hit: true },
      { text: " list: ", hit: false },
      { text: "PRICE", hit: true },
      { text: " x", hit: false }
    ]);
  });

  it("returns the text untouched for a blank or missing query", () => {
    expect(splitHighlight("报价单", "  ")).toEqual([{ text: "报价单", hit: false }]);
    expect(splitHighlight("报价单", "合同")).toEqual([{ text: "报价单", hit: false }]);
  });
});
