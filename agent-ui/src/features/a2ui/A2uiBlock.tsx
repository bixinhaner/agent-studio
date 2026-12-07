import { Component, Suspense, lazy, useCallback, useEffect, useState, type ComponentType, type ReactNode } from "react";
import type { ActionPayload } from "@a2ui/web_core";
import { A2uiImageResolverContext, type A2uiImageResolver } from "./a2ui-image-context";
import { A2uiLinkContext, type A2uiLinkProps } from "./a2ui-link-context";
import "./a2ui.css";

const A2uiSurfaceView = lazy(() => import("./A2uiSurfaceView"));

export type A2uiFollowUp = { prompt: string; action: ActionPayload };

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
}) {
  const { code, complete, mode, onFollowUp, showErrorDetail, resolveImage, renderLink } = props;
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
        setLocalNotice("记录视图中不会发送卡片操作");
        return;
      }
      onFollowUp({ prompt: a2uiActionPrompt(action), action });
    },
    [mode, onFollowUp]
  );

  const handleStateChange = useCallback((state: { status: string; error?: string }) => {
    setError(state.status === "error" ? state.error ?? "A2UI 界面无法显示" : "");
  }, []);

  // Portal readers get the next step; the admin record also gets the compiler
  // error and the card source for troubleshooting.
  const failed = showErrorDetail ? (
    <div className="a2ui-block-error" role="note">
      <span>交互卡片无法显示</span>
      {error ? <span className="a2ui-block-error-detail">{error}</span> : null}
      <A2uiSource code={code} summary="查看卡片源内容" />
    </div>
  ) : (
    <div className="a2ui-block-error" role="note">
      <span>交互卡片无法显示，可以让助手改用文字说明。</span>
    </div>
  );

  return (
    <div className="a2ui-block" data-a2ui-mode={mode} data-a2ui-streaming={complete ? undefined : true}>
      <A2uiLoadBoundary fallback={failed}>
        <Suspense fallback={<div className="a2ui-block-state">界面加载中…</div>}>
          <A2uiImageResolverContext.Provider value={resolveImage ?? null}>
            <A2uiLinkContext.Provider value={renderLink ?? null}>
              <A2uiSurfaceView code={code} complete={complete} onAction={handleAction} onStateChange={handleStateChange} />
            </A2uiLinkContext.Provider>
          </A2uiImageResolverContext.Provider>
        </Suspense>
      </A2uiLoadBoundary>
      {error ? failed : null}
      {notice ? (
        <div className="a2ui-block-notice" role="status">
          {notice}
        </div>
      ) : null}
    </div>
  );
}
