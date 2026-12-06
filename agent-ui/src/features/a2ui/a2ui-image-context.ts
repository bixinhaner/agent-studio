import { createContext } from "react";

/**
 * Turns a `Figure` source (a knowledge-base or conversation file path, as the
 * model would write in a Markdown image) into a URL the browser may load.
 * Returns null when the path cannot be shown. Without a provider (admin
 * record, public share) figures show their caption only.
 */
export type A2uiImageResolver = (src: string) => string | null;

export const A2uiImageResolverContext = createContext<A2uiImageResolver | null>(null);
