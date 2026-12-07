import { Component, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode, type SyntheticEvent } from "react";
import type { ActionPayload } from "@a2ui/web_core";
import { A2uiImageResolverContext, type A2uiImageResolver } from "./a2ui-image-context";
import { A2uiLinkContext, type A2uiLinkProps } from "./a2ui-link-context";
import { A2UI_CHROME, A2uiChromeContext, a2uiCardLanguage } from "./a2ui-chrome";
import "./a2ui.css";

const A2uiSurfaceView = lazy(() => import("./A2uiSurfaceView"));

export type A2uiFollowUp = { prompt: string; action: ActionPayload };

/** Something the reader did with a card, or a card that failed to render. */
export type A2uiInteraction = { type: string; surface: string; detail?: string };

const MAX_EVENTS_PER_CARD = 30;

function surfaceIdOf(code: string): string {
  return /surface\(\s*"([^"]{1,80})"/.exec(code)?.[1] ?? "";
}

/** Names the interaction a click inside a card stands for, or null for clicks that do nothing. */
export function a2uiClickInteraction(target: Element): { type: string; detail?: string } | null {
  const marked = target.closest<HTMLElement>("[data-lc-event]");
  if (marked) return marked.dataset.lcEvent ? { type: marked.dataset.lcEvent } : null;
  if (target.closest("[role='tab']")) return { type: "tab_switch" };
  const link = target.closest<HTMLAnchorElement>("a[href]");
  if (link) {
    let host = "file";
    try {
      const url = new URL(link.href, window.location.href);
      if (/^https?:$/.test(url.protocol) && url.origin !== window.location.origin) host = url.hostname;
    } catch {
      // keep "file"
    }
    return { type: "link_open", detail: host };
  }
  if (target.closest("button")) return { type: "button_click" };
  return null;
}

/**
 * Whether a card action asks for a follow-up. An event with neither a
 * `userMessage` nor context is a placeholder (A2UI requires an action on every
 * Button, e.g. the trigger of a Modal) and stays inside the card.
 */
export function a2uiActionWantsFollowUp(action: Pick<ActionPayload, "userMessage" | "context">): boolean {
  if (typeof action.userMessage === "string" && action.userMessage.trim()) return true;
  return Object.values(action.context ?? {}).some((value) => value !== undefined && value !== null && value !== "");
}

/** Text drafted into the composer when a card action fires. */
export function a2uiActionPrompt(action: Pick<ActionPayload, "name" | "userMessage" | "context">): string {
  // Express has no line continuation: a model writing `\` before a newline in a
  // string leaves a literal backslash at each line end.
  const userMessage = typeof action.userMessage === "string" ? action.userMessage.replace(/\\(\r?\n)/g, "$1").trim() : "";
  if (userMessage) return userMessage;
  const entries = Object.entries(action.context ?? {}).filter(([, value]) => value !== undefined && value !== null && value !== "");
  if (!entries.length) return action.name;
  const details = entries
    .map(([key, value]) => `${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`)
    .join("；");
  return `${action.name}（${details}）`;
}

class A2uiLoadBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function A2uiSource(props: { code: string; summary: string }) {
  return (
    <details className="a2ui-block-source">
      <summary>{props.summary}</summary>
      <pre>{props.code}</pre>
    </details>
  );
}

/**
 * An A2UI card inside an assistant reply.
 *
 * - `interactive` (portal chat): an action drafts its follow-up into the
 *   composer through `onFollowUp`; nothing is ever sent automatically.
 * - `readonly` (admin conversation record, public share): the card renders the
 *   same way, inputs stay local and actions only show a notice.
 */
export function A2uiBlock(props: {
  code: string;
  complete: boolean;
  mode: "interactive" | "readonly";
  onFollowUp?: (followUp: A2uiFollowUp) => void;
  notice?: string;
  showErrorDetail?: boolean;
  /** Turns `Figure` paths into loadable URLs; figures show only their caption without it. */
  resolveImage?: A2uiImageResolver;
  /** Link component of the surface's own Markdown, so card links open files and pages the same way. */
  renderLink?: ComponentType<A2uiLinkProps>;
  /** Reader interactions and render failures, for usage measurement (portal only). */
  onInteraction?: (interaction: A2uiInteraction) => void;
}) {
  const { code, complete, mode, onFollowUp, showErrorDetail, resolveImage, renderLink, onInteraction } = props;
  const chrome = useMemo(() => A2UI_CHROME[a2uiCardLanguage(code)], [code]);
  const surface = useMemo(() => surfaceIdOf(code), [code]);
  const sent = useRef<{ count: number; inputs: Set<string>; failed: boolean }>({ count: 0, inputs: new Set(), failed: false });
  const report = useCallback(
    (interaction: { type: string; detail?: string }) => {
      if (!onInteraction || sent.current.count >= MAX_EVENTS_PER_CARD) return;
      sent.current.count += 1;
      onInteraction({ ...interaction, surface });
    },
    [onInteraction, surface]
  );
  const onClickCapture = useCallback(
    (event: SyntheticEvent) => {
      if (!complete || !(event.target instanceof Element)) return;
      const interaction = a2uiClickInteraction(event.target);
      if (interaction) report(interaction);
    },
    [complete, report]
  );
  const onChangeCapture = useCallback(
    (event: SyntheticEvent) => {
      if (!complete || !(event.target instanceof Element)) return;
      if (event.target.closest("[data-lc-event]")) return;
      // One event per kind of input per card: a slider drag is many changes.
      const type = event.target.closest(".a2ui-x-calc") ? "calculator_input" : "input_change";
      if (sent.current.inputs.has(type)) return;
      sent.current.inputs.add(type);
      report({ type });
    },
    [complete, report]
  );
  const [error, setError] = useState("");
  const [localNotice, setLocalNotice] = useState("");
  const notice = props.notice || localNotice;

  useEffect(() => {
    if (!localNotice) return;
    const timer = window.setTimeout(() => setLocalNotice(""), 5000);
    return () => window.clearTimeout(timer);
  }, [localNotice]);

  const handleAction = useCallback(
    (action: ActionPayload) => {
      if (!a2uiActionWantsFollowUp(action)) return;
      if (mode === "readonly" || !onFollowUp) {
        setLocalNotice(chrome.readonlyAction);
        return;
      }
      onFollowUp({ prompt: a2uiActionPrompt(action), action });
    },
    [chrome, mode, onFollowUp]
  );

  const handleStateChange = useCallback((state: { status: string; error?: string }) => {
    setError(state.status === "error" ? state.error ?? "A2UI" : "");
  }, []);

  useEffect(() => {
    if (!error || !complete || sent.current.failed) return;
    sent.current.failed = true;
    report({ type: "render_failed", detail: error.slice(0, 200) });
  }, [complete, error, report]);

  // Readers get the card's text instead (rendered by the surface view); the
  // admin record also gets the compiler error and the card source.
  const failed = showErrorDetail ? (
    <div className="a2ui-block-error" role="note">
      <span>{chrome.renderFailedAdmin}</span>
      {error ? <span className="a2ui-block-error-detail">{error}</span> : null}
      <A2uiSource code={code} summary={chrome.viewSource} />
    </div>
  ) : (
    <div className="a2ui-block-error" role="note">
      <span>{chrome.renderFailed}</span>
    </div>
  );

  return (
    <div
      className="a2ui-block"
      data-a2ui-mode={mode}
      data-a2ui-streaming={complete ? undefined : true}
      onClickCapture={onInteraction ? onClickCapture : undefined}
      onChangeCapture={onInteraction ? onChangeCapture : undefined}
    >
      <A2uiChromeContext.Provider value={chrome}>
        <A2uiLoadBoundary fallback={failed}>
          <Suspense fallback={<div className="a2ui-block-state">{chrome.loading}</div>}>
            <A2uiImageResolverContext.Provider value={resolveImage ?? null}>
              <A2uiLinkContext.Provider value={renderLink ?? null}>
                {error ? failed : null}
                <A2uiSurfaceView code={code} complete={complete} onAction={handleAction} onStateChange={handleStateChange} />
              </A2uiLinkContext.Provider>
            </A2uiImageResolverContext.Provider>
          </Suspense>
        </A2uiLoadBoundary>
      </A2uiChromeContext.Provider>
      {notice ? (
        <div className="a2ui-block-notice" role="status">
          {notice}
        </div>
      ) : null}
    </div>
  );
}
