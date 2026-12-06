import { isValidElement, type ReactNode } from "react";

/**
 * A2UI Express blocks arrive inside the assistant's Markdown as literal
 * `<a2ui> … </a2ui>` lines. Before Markdown rendering they are rewritten into
 * fenced code blocks with the info string `a2ui` (or `a2uipending` while the
 * closing tag has not streamed in yet), so every renderer can route them through
 * its existing code-block hook and nothing reaches the raw-HTML pipeline.
 *
 * Tags inside an existing code fence are left alone: an answer that explains
 * A2UI syntax in a code block keeps showing it as code.
 */
export const A2UI_FENCE_LANGUAGE = "a2ui";
// Word characters only: assistant-ui reads the language with /language-(\w+)/.
export const A2UI_PENDING_FENCE_LANGUAGE = "a2uipending";

const OPEN_TAG = "<a2ui>";
const CLOSE_TAG = "</a2ui>";
const FENCE_PATTERN = /^\s{0,3}(`{3,}|~{3,})(.*)$/;

type Line = { content: string; ending: string };
type Fence = { marker: "`" | "~"; length: number };

function splitLines(text: string): Line[] {
  const lines: Line[] = [];
  const pattern = /([^\r\n]*)(\r\n|\n|\r|$)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    if (!match[0]) break;
    lines.push({ content: match[1], ending: match[2] });
  }
  return lines;
}

function nextFence(line: string, current: Fence | null): Fence | null {
  const match = line.match(FENCE_PATTERN);
  if (!match) return current;
  const marker = match[1][0] as "`" | "~";
  if (!current) {
    // A backtick fence's info string may not contain backticks.
    if (marker === "`" && match[2].includes("`")) return current;
    return { marker, length: match[1].length };
  }
  if (marker === current.marker && match[1].length >= current.length && match[2].trim() === "") return null;
  return current;
}

export type A2uiSegment =
  | { type: "text"; text: string }
  | { type: "a2ui"; code: string; complete: boolean };

/** Splits Markdown into text and A2UI blocks, ignoring tags inside code fences. */
export function splitA2uiBlocks(text: string): A2uiSegment[] {
  if (!text.includes(OPEN_TAG)) return [{ type: "text", text }];
  const segments: A2uiSegment[] = [];
  let buffer = "";
  let fence: Fence | null = null;
  let block: { lines: string[] } | null = null;

  const flushText = () => {
    if (buffer) segments.push({ type: "text", text: buffer });
    buffer = "";
  };

  for (const line of splitLines(text)) {
    if (block) {
      const closeAt = line.content.indexOf(CLOSE_TAG);
      if (closeAt < 0) {
        block.lines.push(line.content);
        continue;
      }
      const before = line.content.slice(0, closeAt);
      if (before.trim()) block.lines.push(before);
      segments.push({ type: "a2ui", code: block.lines.join("\n").trim(), complete: true });
      block = null;
      const after = line.content.slice(closeAt + CLOSE_TAG.length);
      if (after.trim()) buffer += after.trimStart() + line.ending;
      continue;
    }

    const activeFence = fence;
    fence = nextFence(line.content, fence);
    const trimmed = line.content.trimStart();
    if (!activeFence && trimmed.startsWith(OPEN_TAG)) {
      flushText();
      const rest = trimmed.slice(OPEN_TAG.length);
      const closeAt = rest.indexOf(CLOSE_TAG);
      if (closeAt >= 0) {
        segments.push({ type: "a2ui", code: rest.slice(0, closeAt).trim(), complete: true });
        const after = rest.slice(closeAt + CLOSE_TAG.length);
        if (after.trim()) buffer += after.trimStart() + line.ending;
        continue;
      }
      block = { lines: rest.trim() ? [rest] : [] };
      continue;
    }
    buffer += line.content + line.ending;
  }

  if (block) {
    flushText();
    segments.push({ type: "a2ui", code: block.lines.join("\n").trim(), complete: false });
  } else {
    flushText();
  }
  return segments;
}

function flattenNodeText(value: ReactNode): string {
  if (value === null || value === undefined || typeof value === "boolean") return "";
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(flattenNodeText).join("");
  if (isValidElement(value)) return flattenNodeText((value.props as { children?: ReactNode }).children);
  return "";
}

function fenceFor(code: string): string {
  let longest = 0;
  for (const run of code.match(/~+/g) ?? []) longest = Math.max(longest, run.length);
  return "~".repeat(Math.max(3, longest + 1));
}

function ensureBlockBoundary(text: string): string {
  if (!text || text.endsWith("\n\n")) return text;
  return text.endsWith("\n") ? `${text}\n` : `${text}\n\n`;
}

/**
 * While a reply streams, `<a2ui>` arrives a few characters at a time. A last
 * line that is only the start of the tag (`<`, `<a2`, `<a2ui`) is held back
 * so it never flashes as text; the next characters either open a card or
 * show it as ordinary text.
 */
export function withoutPartialOpenTag(text: string): string {
  const match = /(?:^|\n)[ \t]*(<(?:a(?:2(?:ui?)?)?)?)$/.exec(text);
  return match ? text.slice(0, text.length - match[1].length) : text;
}

/** Rewrites `<a2ui>` blocks into `~~~a2ui` fences for Markdown renderers. */
export function expandA2uiBlocks(streamed: string): string {
  const text = withoutPartialOpenTag(streamed);
  const segments = splitA2uiBlocks(text);
  if (segments.length === 1 && segments[0].type === "text") return text;
  let output = "";
  for (const segment of segments) {
    if (segment.type === "text") {
      output += segment.text;
      continue;
    }
    const fence = fenceFor(segment.code);
    const language = segment.complete ? A2UI_FENCE_LANGUAGE : A2UI_PENDING_FENCE_LANGUAGE;
    output = ensureBlockBoundary(output);
    output += `${fence}${language}\n${segment.code}\n${fence}\n\n`;
  }
  return output;
}

/**
 * Removes A2UI blocks for plain-text surfaces (conversation list previews,
 * copied text, channels without a renderer). `placeholder` replaces each block.
 */
export function stripA2uiBlocks(text: string, placeholder = ""): string {
  const segments = splitA2uiBlocks(text);
  if (segments.length === 1 && segments[0].type === "text") return text;
  return segments
    .map((segment) => (segment.type === "text" ? segment.text : placeholder ? `${placeholder}\n` : ""))
    .join("");
}

export function hasA2uiBlock(text: string): boolean {
  return splitA2uiBlocks(text).some((segment) => segment.type === "a2ui");
}

/** For react-markdown `pre` overrides: the A2UI code inside a rewritten fence, if any. */
export function extractA2uiCodeFromPreChildren(children: ReactNode): { code: string; complete: boolean } | null {
  const codeNode = Array.isArray(children) ? children[0] : children;
  if (!isValidElement(codeNode)) return null;
  const props = codeNode.props as { className?: unknown; children?: ReactNode };
  const className = typeof props.className === "string" ? props.className : "";
  const match = className.match(/\blanguage-(a2ui(?:pending)?)\b/);
  if (!match) return null;
  const code = flattenNodeText(props.children).replace(/\n$/, "");
  return { code, complete: match[1] === A2UI_FENCE_LANGUAGE };
}
