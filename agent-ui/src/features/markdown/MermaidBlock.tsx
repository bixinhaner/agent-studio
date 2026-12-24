import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { CheckIcon, CopyIcon, DownloadIcon, Maximize2Icon, MinusIcon, PlusIcon, XIcon } from "lucide-react";
import { isDynamicImportLoadError, reloadOnceForStaleDynamicImport } from "../../lib/stale-chunk-reload";
import { downloadMermaidImage, mermaidSvgSize, renderMermaid, type MermaidTheme } from "./mermaid-renderer";

const LABELS = {
  zh: {
    drawing: "正在生成流程图…",
    diagram: "流程图",
    failed: "这张流程图无法显示，下面是它的源码。",
    loadFailed: "流程图组件加载失败，请刷新页面后重试。",
    copy: "复制源码",
    copied: "已复制",
    enlarge: "放大查看",
    download: "下载图片",
    downloadFailed: "下载失败，请重试",
    zoomIn: "放大",
    zoomOut: "缩小",
    fit: "适应窗口",
    close: "关闭"
  },
  en: {
    drawing: "Drawing the diagram…",
    diagram: "Diagram",
    failed: "This diagram cannot be displayed. Its source is below.",
    loadFailed: "The diagram viewer did not load. Refresh the page and try again.",
    copy: "Copy source",
    copied: "Copied",
    enlarge: "Enlarge",
    download: "Download image",
    downloadFailed: "Download failed. Try again.",
    zoomIn: "Zoom in",
    zoomOut: "Zoom out",
    fit: "Fit to window",
    close: "Close"
  }
} as const;
type Labels = (typeof LABELS)[keyof typeof LABELS];
export type MermaidLocale = keyof typeof LABELS;

function pageLocale(): MermaidLocale {
  if (typeof document === "undefined") return "en";
  return /^zh/i.test(document.documentElement.lang || navigator.language || "") ? "zh" : "en";
}

function subscribeTheme(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-portal-theme"] });
  return () => observer.disconnect();
}
const readTheme = (): MermaidTheme => (document.documentElement.dataset.portalTheme === "dark" ? "dark" : "light");

function DownloadButton({ code, labels }: { code: string; labels: Labels }) {
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  const download = async () => {
    setState("busy");
    try {
      await downloadMermaidImage(code);
      setState("idle");
    } catch {
      setState("failed");
    }
  };
  return (
    <button type="button" disabled={state === "busy"} onClick={() => void download()}>
      <DownloadIcon size={14} aria-hidden="true" />
      <span aria-live="polite">{state === "failed" ? labels.downloadFailed : labels.download}</span>
    </button>
  );
}

const MIN_SCALE = 0.1;
const MAX_SCALE = 6;

function MermaidViewer(props: { svg: string; code: string; labels: Labels; onClose(): void }) {
  const { svg, code, labels, onClose } = props;
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const size = mermaidSvgSize(svg);
  const [scale, setScale] = useState(1);

  const fit = (minimum: number) => {
    const stage = stageRef.current;
    if (!stage?.clientWidth) return;
    const whole = Math.min((stage.clientWidth - 32) / size.width, (stage.clientHeight - 32) / size.height, 2);
    setScale(Math.max(whole, minimum));
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) {
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
    }
    // A long diagram opens at a legible size and scrolls; "Fit to window" shows all of it.
    fit(0.6);
    // Sized once when opened; afterwards the reader sets the zoom.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const zoom = (factor: number) => setScale((value) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, value * factor)));
  return createPortal(
    <dialog
      ref={dialogRef}
      className="markdown-mermaid-viewer"
      aria-label={labels.diagram}
      onClose={onClose}
      onCancel={(event) => event.stopPropagation()}
    >
      <div className="markdown-mermaid-viewer-bar">
        <button type="button" aria-label={labels.zoomOut} title={labels.zoomOut} onClick={() => zoom(1 / 1.25)}><MinusIcon size={18} /></button>
        <span className="markdown-mermaid-viewer-scale">{Math.round(scale * 100)}%</span>
        <button type="button" aria-label={labels.zoomIn} title={labels.zoomIn} onClick={() => zoom(1.25)}><PlusIcon size={18} /></button>
        <button type="button" onClick={() => fit(MIN_SCALE)}>{labels.fit}</button>
        <DownloadButton code={code} labels={labels} />
        <button type="button" className="is-close" aria-label={labels.close} title={labels.close} onClick={onClose}><XIcon size={18} /></button>
      </div>
      <div
        ref={stageRef}
        className="markdown-mermaid-viewer-stage"
        tabIndex={0}
        role="group"
        aria-label={labels.diagram}
      >
        <div
          className="markdown-mermaid-viewer-canvas"
          style={{ width: size.width * scale, height: size.height * scale }}
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      </div>
    </dialog>,
    document.body
  );
}

function MermaidSource({ code, labels }: { code: string; labels: Labels }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <>
      <div className="markdown-mermaid-tools">
        <button type="button" onClick={() => void navigator.clipboard.writeText(code).then(() => setCopied(true), () => undefined)}>
          {copied ? <CheckIcon size={14} aria-hidden="true" /> : <CopyIcon size={14} aria-hidden="true" />}
          {copied ? labels.copied : labels.copy}
        </button>
      </div>
      <pre className="markdown-mermaid-source">{code}</pre>
    </>
  );
}

/**
 * A Mermaid diagram. While its code is still being written (`complete` false) nothing is
 * drawn, so half a diagram never shows as an error.
 */
export function MarkdownMermaidBlock(props: { code: string; complete?: boolean; locale?: MermaidLocale }) {
  const { code, complete = true } = props;
  const labels: Labels = LABELS[props.locale ?? pageLocale()];
  const theme = useSyncExternalStore(subscribeTheme, readTheme, () => "light" as const);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const bindRef = useRef<((element: Element) => void) | undefined>(undefined);
  const [state, setState] = useState<{ status: "loading" | "ready" | "error" | "load-error"; svg: string }>({ status: "loading", svg: "" });
  const [viewerOpen, setViewerOpen] = useState(false);

  useEffect(() => {
    if (!complete) return;
    let active = true;
    renderMermaid(code, theme).then(
      (result) => {
        if (!active) return;
        bindRef.current = result.bindFunctions;
        setState({ status: "ready", svg: result.svg });
      },
      (error: unknown) => {
        if (!active) return;
        const loadError = isDynamicImportLoadError(error);
        if (loadError && reloadOnceForStaleDynamicImport()) return;
        setState({ status: loadError ? "load-error" : "error", svg: "" });
      }
    );
    return () => {
      active = false;
    };
  }, [code, complete, theme]);

  useEffect(() => {
    if (state.status === "ready" && canvasRef.current) bindRef.current?.(canvasRef.current);
  }, [state.status, state.svg]);

  if (!complete || state.status === "loading") {
    return (
      <div className="markdown-mermaid-block" data-status="loading">
        <div className="markdown-mermaid-status" role="status">{labels.drawing}</div>
      </div>
    );
  }
  if (state.status !== "ready") {
    return (
      <div className="markdown-mermaid-block markdown-mermaid-block-error" data-status="error">
        <p className="markdown-mermaid-status">{state.status === "load-error" ? labels.loadFailed : labels.failed}</p>
        <MermaidSource code={code} labels={labels} />
      </div>
    );
  }
  return (
    <div className="markdown-mermaid-block" data-status="ready">
      <div className="markdown-mermaid-tools">
        <button type="button" onClick={() => setViewerOpen(true)}>
          <Maximize2Icon size={14} aria-hidden="true" />
          {labels.enlarge}
        </button>
        <DownloadButton code={code} labels={labels} />
      </div>
      <div
        ref={canvasRef}
        className="markdown-mermaid-canvas"
        role="img"
        aria-label={labels.diagram}
        onClick={() => setViewerOpen(true)}
        dangerouslySetInnerHTML={{ __html: state.svg }}
      />
      {viewerOpen ? <MermaidViewer svg={state.svg} code={code} labels={labels} onClose={() => setViewerOpen(false)} /> : null}
    </div>
  );
}
