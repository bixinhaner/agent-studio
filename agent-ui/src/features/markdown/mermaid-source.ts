const NEEDS_QUOTES = /[()[\]{}<>"@;#|]/;

function quoteLabel(label: string): string {
  const text = label.trim();
  return `"${text.replace(/"/g, "#quot;")}"`;
}

/**
 * Quotes flowchart labels that hold characters Mermaid reads as syntax, the usual mistake
 * in generated diagrams: `A[UE (终端)]` → `A["UE (终端)"]`. Other diagram types are returned as is.
 */
export function repairMermaidSource(code: string): string {
  if (!/^\s*(?:%%.*\n\s*)*(?:flowchart|graph)\b/i.test(code)) return code;
  // One pass over quoted text (kept), edge labels, then node labels, so a fixed label is never touched twice.
  const token =
    /"[^"\n]*"|\|([^|"\n]+)\||([\w\u3400-\u9fff-]+)(?:\[(?![[("/\\])(.*?)\](?=\s*(?:$|[-=~<&;]|:::|\]))|\{(?![{"])(.*?)\}(?=\s*(?:$|[-=~<&;]|:::))|\((?![(["])(.*?)\)(?=\s*(?:$|[-=~<&;]|:::)))/g;
  return code
    .split("\n")
    .map((line) =>
      /^\s*(?:%%|classDef|class|style|linkStyle|click|subgraph)\b/.test(line)
        ? line
        : line.replace(token, (raw, edge?: string, id?: string, square?: string, curly?: string, round?: string) => {
            if (edge !== undefined) return NEEDS_QUOTES.test(edge) ? `|${quoteLabel(edge)}|` : raw;
            if (square !== undefined) return NEEDS_QUOTES.test(square) ? `${id}[${quoteLabel(square)}]` : raw;
            if (curly !== undefined) return NEEDS_QUOTES.test(curly) ? `${id}{${quoteLabel(curly)}}` : raw;
            if (round !== undefined) return NEEDS_QUOTES.test(round) ? `${id}(${quoteLabel(round)})` : raw;
            return raw;
          })
    )
    .join("\n");
}

/**
 * Mermaid leaves codes such as `#124;` and `#quot;` escaped twice in SVG text, so readers would see
 * `&#124;`. Turns them back into the character, still escaped where markup needs it.
 */
export function decodeMermaidEntities(svg: string): string {
  return svg.replace(/&amp;(?:#(\d{1,7})|(quot|amp|lt|gt|nbsp));/g, (raw, digits?: string, name?: string) => {
    if (name) return name === "nbsp" ? "\u00a0" : `&${name};`;
    const code = Number(digits);
    // Control characters and values outside Unicode are not text.
    if (code < 32 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return raw;
    const character = String.fromCodePoint(code);
    return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" } as Record<string, string>)[character] ?? character;
  });
}
