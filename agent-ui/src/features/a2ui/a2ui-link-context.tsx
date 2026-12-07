import { createContext, useContext, type ComponentType, type ReactNode } from "react";
import remarkCjkFriendly from "remark-cjk-friendly";
import remarkGfm from "remark-gfm";

export type A2uiLinkProps = { href?: string; children?: ReactNode };

/**
 * How a Markdown link inside a card is drawn. Each surface passes the link
 * component its own Markdown uses (portal: file preview and new-tab web
 * links; admin record: thread files; public share: web links only), so a
 * link behaves the same inside and outside a card.
 */
export const A2uiLinkContext = createContext<ComponentType<A2uiLinkProps> | null>(null);

const WEB_LINK = /^(?:https?:|mailto:|tel:)/i;

/** Link of card Markdown: the surface's link component, else web links in a new tab and other targets as text. */
export function A2uiLink({ href, children }: A2uiLinkProps & { node?: unknown }) {
  const Link = useContext(A2uiLinkContext);
  if (Link) return <Link href={href}>{children}</Link>;
  if (href && WEB_LINK.test(href.trim())) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  }
  return <span>{children}</span>;
}

/** Remark plugins of card Markdown: GFM, and emphasis that works next to CJK punctuation. */
export const A2UI_REMARK_PLUGINS = [remarkGfm, remarkCjkFriendly];
