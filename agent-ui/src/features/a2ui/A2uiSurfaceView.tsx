import { useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import { A2UI_REMARK_PLUGINS, A2uiLink } from "./a2ui-link-context";
import { A2uiSurface, MarkdownComponentContext, type MarkdownComponentProps } from "@a2ui/react";
import { MessageProcessor, type ActionPayload } from "@a2ui/web_core";
import { basicCatalog } from "@a2ui/web_core/catalogs/basic/v1";
import { derivePortalCatalog } from "./a2ui-catalog";
import { compileA2uiBlock } from "./a2ui-compiler";
import { useA2uiChrome } from "./a2ui-chrome";
import { a2uiFallbackText } from "./a2ui-fallback";
import { portalComponentImplementations } from "./a2ui-portal-renderers";
import { fixEscapedLineBreaks } from "./a2ui-text";

export type A2uiActionHandler = (action: ActionPayload) => void;

const SURFACE_MARKDOWN_COMPONENTS = { a: A2uiLink };

function A2uiMarkdown({ markdown }: MarkdownComponentProps) {
  return (
    <span className="a2ui-markdown">
      <ReactMarkdown remarkPlugins={A2UI_REMARK_PLUGINS} components={SURFACE_MARKDOWN_COMPONENTS}>{fixEscapedLineBreaks(markdown)}</ReactMarkdown>
    </span>
  );
}

let renderCatalogs: unknown[] | undefined;

/**
 * The portal catalog with React renderers for agent-studio's components, and
 * the basic catalog for cards written before the portal catalog existed.
 */
function a2uiRenderCatalogs(): unknown[] {
  if (!renderCatalogs) renderCatalogs = [derivePortalCatalog(portalComponentImplementations()), basicCatalog];
  return renderCatalogs;
}

type SurfaceState =
  | { status: "pending" }
  | { status: "error"; error: string }
  | { status: "ready"; processor: MessageProcessor<never> };

/**
 * Compiles and renders one A2UI block. Each block owns its processor, so
 * surfaces from different replies never share data. While the block streams,
 * the last version that compiled stays on screen.
 */
export default function A2uiSurfaceView(props: {
  code: string;
  complete: boolean;
  onAction?: A2uiActionHandler;
  onStateChange?: (state: { status: "pending" | "error" | "ready"; error?: string }) => void;
}) {
  const { code, complete, onAction, onStateChange } = props;
  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;
  const lastReady = useRef<SurfaceState | null>(null);

  const state = useMemo<SurfaceState>(() => {
    const compiled = compileA2uiBlock(code, complete);
    if (!compiled.ok) {
      if (!complete) return lastReady.current ?? { status: "pending" };
      return { status: "error", error: compiled.error };
    }
    try {
      const processor = new MessageProcessor(a2uiRenderCatalogs() as never[], (action) => {
        onActionRef.current?.(action);
      }) as MessageProcessor<never>;
      const errors = processor.processMessagesWithErrors(compiled.messages);
      if (errors.length > 0 && processor.model.surfacesMap.size === 0) {
        const first = errors[0] as { error?: { message?: string } };
        return complete
          ? { status: "error", error: first.error?.message ?? "A2UI" }
          : lastReady.current ?? { status: "pending" };
      }
      return { status: "ready", processor };
    } catch (error) {
      if (!complete) return lastReady.current ?? { status: "pending" };
      return { status: "error", error: error instanceof Error ? error.message : String(error) };
    }
  }, [code, complete]);

  if (state.status === "ready") lastReady.current = state;

  const [surfaceErrors, setSurfaceErrors] = useState<string[]>([]);
  useEffect(() => {
    setSurfaceErrors([]);
    if (state.status !== "ready") return;
    const subscriptions = [...state.processor.model.surfacesMap.values()].map((surface) =>
      surface.onError.subscribe((payload: { message: string }) => {
        setSurfaceErrors((current) => (current.length >= 5 ? current : [...current, payload.message]));
      })
    );
    return () => subscriptions.forEach((subscription) => subscription.unsubscribe());
  }, [state]);

  useEffect(() => {
    onStateChange?.(
      state.status === "error"
        ? { status: "error", error: state.error }
        : { status: state.status }
    );
  }, [state, onStateChange]);

  const chrome = useA2uiChrome();
  const fallback = useMemo(() => (state.status === "error" ? a2uiFallbackText(code) : ""), [code, state.status]);

  if (state.status === "pending") return <div className="a2ui-block-state">{chrome.generating}</div>;
  // A card that does not render still shows what it says.
  if (state.status === "error") {
    return fallback ? (
      <div className="a2ui-block-fallback">
        <ReactMarkdown remarkPlugins={A2UI_REMARK_PLUGINS} components={SURFACE_MARKDOWN_COMPONENTS}>{fallback}</ReactMarkdown>
      </div>
    ) : null;
  }

  const surfaces = [...state.processor.model.surfacesMap.values()];
  return (
    <MarkdownComponentContext.Provider value={A2uiMarkdown}>
      <div className="a2ui-surface-host" data-a2ui-errors={surfaceErrors.length || undefined}>
        {surfaces.map((surface) => (
          <A2uiSurface key={surface.id} surface={surface as never} />
        ))}
      </div>
    </MarkdownComponentContext.Provider>
  );
}
