/**
 * The readable text of an A2UI block that did not compile or render, so the
 * reader still gets the answer instead of an error. It takes the block's
 * string literals in order and keeps the ones that read as content, dropping
 * ids, enum words, URLs on their own and data keys.
 */

const ENUM_WORDS = new Set([
  "neutral", "info", "success", "warning", "danger", "brand", "inherit", "positive", "negative",
  "bar", "hbar", "line", "area", "pie", "donut", "done", "current", "todo", "error", "high", "medium", "low",
  "horizontal", "vertical", "start", "center", "end", "stretch", "spaceBetween", "spaceAround", "spaceEvenly",
  "primary", "borderless", "default", "caption", "body", "chips", "checkbox", "mutuallyExclusive", "multipleSelection",
  "contain", "cover", "fill", "none", "scaleDown", "icon", "avatar", "smallFeature", "mediumFeature", "largeFeature", "header",
  "longText", "shortText", "number", "obscured"
]);

function unescape(value: string): string {
  return value.replace(/\\(["\\nt])/g, (_, char: string) => (char === "n" ? "\n" : char === "t" ? "\t" : char));
}

function readsAsContent(value: string): boolean {
  const text = value.trim();
  if (!text) return false;
  if (ENUM_WORDS.has(text)) return false;
  // A lone identifier (surface ids, event names, keys) or a bare path or URL.
  if (/^[A-Za-z_][\w-]*$/.test(text) && text.length < 24 && !/[A-Z].*[a-z].*\s/.test(text)) return false;
  if (/^(https?:\/\/|\/)\S+$/.test(text)) return false;
  return true;
}

export function a2uiFallbackText(code: string): string {
  const parts: string[] = [];
  const pattern = /r"""([\s\S]*?)"""|"((?:[^"\\]|\\.)*)"/g;
  for (const match of code.matchAll(pattern)) {
    const before = code.slice(Math.max(0, match.index - 12), match.index);
    // Skip the surface id and component references in `surface("…")`.
    if (/surface\(\s*$/.test(before)) continue;
    const raw = match[1] !== undefined ? `\`\`\`\n${match[1].trim()}\n\`\`\`` : unescape(match[2]);
    if (match[1] === undefined && !readsAsContent(raw)) continue;
    if (parts[parts.length - 1] !== raw) parts.push(raw);
  }
  return parts.join("\n\n").trim();
}
