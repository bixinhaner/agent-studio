type MdastNode = { type: string; value?: string; children?: MdastNode[] };

const BREAK_TAG = /<br\s*\/?>/gi;

function breakNodes(value: string): MdastNode[] | null {
  if (!value.replace(BREAK_TAG, "").trim()) return (value.match(BREAK_TAG) ?? []).map(() => ({ type: "break" }));
  return null;
}

function convert(node: MdastNode): void {
  if (!node.children) return;
  node.children = node.children.flatMap((child) => {
    if (child.type === "html" && child.value && /<br\s*\/?>/i.test(child.value)) {
      const breaks = breakNodes(child.value);
      if (breaks) {
        // On a line of its own the tag is a block, which can hold no bare line break.
        const inline = ["paragraph", "tableCell", "heading", "emphasis", "strong", "delete", "link"].includes(node.type);
        return inline ? breaks : [{ type: "paragraph", children: breaks }];
      }
      // "<br>" followed by plain text on the next line is read as one HTML block.
      const rest = child.value.split(BREAK_TAG);
      if (!rest.some((text) => /[<>]/.test(text))) {
        const children = rest.flatMap((text, index): MdastNode[] => [
          ...(index ? [{ type: "break" }] : []),
          ...(text.trim() ? [{ type: "text", value: text.trim() }] : [])
        ]);
        return [{ type: "paragraph", children }];
      }
      return [child];
    }
    convert(child);
    return [child];
  });
}

/** Models write `<br>` for a line break, mostly in table cells. Only that tag is honoured; other HTML stays text. */
export function remarkHtmlBreaks() {
  return (tree: unknown) => convert(tree as MdastNode);
}
