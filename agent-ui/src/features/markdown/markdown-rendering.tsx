import type { CodeHeaderProps, SyntaxHighlighterProps } from "@assistant-ui/react-markdown";
import type { Options } from "react-markdown";
import rehypeKatex from "rehype-katex";
import rehypeRaw from "rehype-raw";
import { isValidElement, type ReactNode, type TableHTMLAttributes } from "react";
import remarkCjkFriendly from "remark-cjk-friendly";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { MarkdownMermaidBlock } from "./MermaidBlock";
import { remarkHtmlBreaks } from "./remark-html-breaks";

export { MarkdownMermaidBlock };

// remark-cjk-friendly: `**标题：**正文` is bold too (CommonMark alone leaves the ** when CJK punctuation meets text).
// singleTilde off: "100~200 与 300~400" are ranges, only ~~text~~ is struck through.
export const MARKDOWN_REMARK_PLUGINS: NonNullable<Options["remarkPlugins"]> = [[remarkGfm, { singleTilde: false }], remarkCjkFriendly, remarkMath, remarkHtmlBreaks];
export const MARKDOWN_REHYPE_PLUGINS = [rehypeKatex];
export const PREVIEW_MARKDOWN_REHYPE_PLUGINS = [rehypeRaw, ...MARKDOWN_REHYPE_PLUGINS];

type MarkdownTableProps = TableHTMLAttributes<HTMLTableElement> & {
  node?: unknown;
};

function flattenNodeText(value: ReactNode): string {
  if (value === null || value === undefined || typeof value === "boolean") return "";
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map((item) => flattenNodeText(item)).join("");
  if (isValidElement(value)) {
    return flattenNodeText((value.props as { children?: ReactNode }).children);
  }
  return "";
}

function EmptyCodeHeader(_props: CodeHeaderProps) {
  return null;
}

export function MarkdownTable({ className, node: _node, ...props }: MarkdownTableProps) {
  return (
    <div className="markdown-table-scroll">
      <table className={className ? `aui-md-table ${className}` : "aui-md-table"} {...props} />
    </div>
  );
}

export function extractMermaidCodeFromPreChildren(children: ReactNode): string | null {
  const codeNode = Array.isArray(children) ? children[0] : children;
  if (!isValidElement(codeNode)) return null;
  const props = codeNode.props as { className?: unknown; children?: ReactNode };

  const className = typeof props.className === "string" ? props.className : "";
  if (!/\blanguage-mermaid\b/.test(className)) return null;

  const code = flattenNodeText(props.children).replace(/\n$/, "");
  return code.trim() ? code : null;
}

export function MarkdownMermaidSyntaxHighlighter(props: SyntaxHighlighterProps) {
  return <MarkdownMermaidBlock code={props.code} />;
}

export const MARKDOWN_COMPONENTS_BY_LANGUAGE = {
  mermaid: {
    CodeHeader: EmptyCodeHeader,
    SyntaxHighlighter: MarkdownMermaidSyntaxHighlighter
  }
};
