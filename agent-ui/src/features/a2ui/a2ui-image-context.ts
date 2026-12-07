import { createContext } from "react";

export type A2uiMediaKind = "image" | "video" | "audio";

/**
 * Turns a media source that is a knowledge-base or conversation file path (as
 * the model would write in a Markdown image) into a URL the browser may load.
 * Returns null when the path cannot be shown. Each surface (portal, admin
 * record, public share) passes the rules its Markdown images follow; web URLs
 * never need it.
 */
export type A2uiImageResolver = (src: string, kind: A2uiMediaKind) => string | null;

export const A2uiImageResolverContext = createContext<A2uiImageResolver | null>(null);

const WEB_URL = /^https?:\/\//i;

/** A safe URL for a card's media source: http(s) as is, file paths through the resolver. */
export function resolveA2uiMediaUrl(raw: unknown, kind: A2uiMediaKind, resolver: A2uiImageResolver | null): string | null {
  if (typeof raw !== "string") return null;
  const src = raw.trim();
  if (!src || src.startsWith("//")) return null;
  if (WEB_URL.test(src)) {
    try {
      return new URL(src).href;
    } catch {
      return null;
    }
  }
  if (kind === "image" && /^data:image\/(png|jpe?g|gif|webp|avif);base64,/i.test(src)) return src;
  if (/^[a-z][a-z0-9+.-]*:/i.test(src) && !/^file:/i.test(src)) return null;
  return resolver ? resolver(src, kind) : null;
}
