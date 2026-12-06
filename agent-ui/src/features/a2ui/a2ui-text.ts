/**
 * Models sometimes double-escape line breaks in A2UI strings (`\\n` in the
 * source), which reaches the renderer as a literal backslash-n. Outside code
 * spans and fences that is never meant literally, so it becomes a line break.
 */
const LITERAL_BREAK = /\\n/;

export function fixEscapedLineBreaks(value: string): string {
  if (!LITERAL_BREAK.test(value)) return value;
  return value
    .split(/(```[\s\S]*?```|`[^`\n]*`)/g)
    .map((part, index) => (index % 2 === 1 ? part : part.replace(/\\r\\n|\\n/g, "\n")))
    .join("");
}

export function hasEscapedLineBreak(value: string): boolean {
  return fixEscapedLineBreaks(value) !== value;
}
