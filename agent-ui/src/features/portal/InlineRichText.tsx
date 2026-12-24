import { Fragment, type FC, type ReactNode } from "react";

const INLINE_TOKEN = /(`[^`\n]+`)|\*\*(?!\s)((?:`[^`\n]+`|[^*\n])+?)\*\*|\[([^\]\n]+)\]\(([^)\s]+)\)/g;

/**
 * Bold, inline code and web links for one-line progress updates. Everything else stays
 * plain text, and a link that is not a web address keeps only its label.
 */
export function renderInlineRichText(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let cursor = 0;
  for (const match of text.matchAll(INLINE_TOKEN)) {
    const [raw, code, bold, label, href] = match;
    if (match.index > cursor) nodes.push(text.slice(cursor, match.index));
    if (code) nodes.push(<code key={match.index}>{code.slice(1, -1)}</code>);
    else if (bold) nodes.push(<strong key={match.index}>{renderInlineRichText(bold)}</strong>);
    else if (/^https?:\/\//i.test(href)) {
      nodes.push(<a key={match.index} href={href} target="_blank" rel="noopener noreferrer">{label}</a>);
    } else nodes.push(<Fragment key={match.index}>{renderInlineRichText(label)}</Fragment>);
    cursor = match.index + raw.length;
  }
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

export const InlineRichText: FC<{ text: string }> = ({ text }) => <>{renderInlineRichText(text)}</>;
