import { expect, it } from "vitest";
import { decodeMermaidEntities, repairMermaidSource } from "../mermaid-source";

it("quotes labels that hold syntax characters and leaves valid ones alone", () => {
  const fix = (line: string) => repairMermaidSource(`flowchart LR\n${line}`).split("\n")[1];
  expect(fix("A[UE (终端)] --> B[eNB]")).toBe('A["UE (终端)"] --> B[eNB]');
  expect(fix("A{是否(5G)?} -->|是 (OK)| C(核心网(EPC))")).toBe('A{"是否(5G)?"} -->|"是 (OK)"| C("核心网(EPC)")');
  expect(fix('A["ok (x)"] --> B([圆角]) --> C[(库)]')).toBe('A["ok (x)"] --> B([圆角]) --> C[(库)]');
  expect(repairMermaidSource("sequenceDiagram\nA->>B: f(x)")).toBe("sequenceDiagram\nA->>B: f(x)");
});

it("shows character codes as characters without letting markup through", () => {
  expect(decodeMermaidEntities("<tspan>A &amp;#124; B &amp;quot;x&amp;quot;</tspan>")).toBe("<tspan>A | B &quot;x&quot;</tspan>");
  expect(decodeMermaidEntities("&amp;#60;img&amp;#62; &amp;lt;b&amp;gt; &amp;#0; R&amp;D")).toBe("&lt;img&gt; &lt;b&gt; &amp;#0; R&amp;D");
});
