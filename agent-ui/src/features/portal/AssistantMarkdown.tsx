import { type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useAui, useMessagePartText } from "@assistant-ui/react";
import { makeMarkdownText } from "@assistant-ui/react-ui";
import { ExternalLinkIcon, FileIcon, ImageOffIcon, LinkIcon } from "lucide-react";
import {
  MarkdownMermaidBlock,
  MARKDOWN_REHYPE_PLUGINS,
  MARKDOWN_REMARK_PLUGINS
} from "../markdown/markdown-rendering";
import { PortalMarkdownTable } from "./PortalMarkdownTable";
import { PortalCodeBlock, isCodeBlockFinished } from "./PortalCodeBlock";
import "./portal-answer.css";
import { InlineVisualization, resolveInlineVisualizationFile } from "../inline-visualization/InlineVisualization";
import { type InlineVisualizationFollowUp } from "../inline-visualization/InlineVisualizationFrame";
import { A2uiBlock, type A2uiInteraction } from "../a2ui/A2uiBlock";
import { trackLiveCardsEvent } from "../../lib/live-cards-telemetry";
import { A2UI_FENCE_LANGUAGE, A2UI_PENDING_FENCE_LANGUAGE } from "../a2ui/a2ui-markdown";
import { codexFileCitationPreviewPath, parseCodexFileCitationHref } from "../markdown/file-citations";
import { usePortalI18n } from "./i18n";
import { classifyAssistantLinkHref } from "./assistant-link-behavior";
import {
  IMAGE_FILE_EXTENSIONS,
  buildAssistantContentFileUrl,
  derivePreviewPathWithLabelAnchor,
  fileExtensionFromPreviewPath,
  flattenNodeText,
  isLikelyHttpUrl,
  normalizeMarkdownAssetTarget,
  assistantMarkdownUrlTransform,
  preprocessAssistantMarkdown,
  resolveAssistantMarkdownImagePreviewPath,
  resolveThreadPreviewPathFromHref
} from "./assistant-preview-paths";
import {
  ActiveThreadIdContext,
  AttachmentWorkspaceFilesContext,
  PreviewRequestContext,
  workspaceFilePreviewOptions
} from "./portal-contexts";

/**
 * Follow-ups from in-reply visuals and A2UI cards are drafted into the
 * composer, never sent: the user reviews and edits the prompt before sending.
 */
function useComposerFollowUpDraft() {
  const aui = useAui();
  const { t } = usePortalI18n();
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const draft = useCallback(
    ({ prompt }: { prompt: string }) => {
      // Inside a message `aui.composer()` is that message's edit composer, which
      // is unavailable unless the message is being edited; drafts go to the thread's.
      const composer = aui.thread().composer();
      const current = composer.getState().text.trim();
      composer.setText(current ? `${current}\n\n${prompt}` : prompt);
      setNotice(t("thread.followUpDrafted"));
      window.requestAnimationFrame(() => {
        document
          .querySelector<HTMLElement>(".portal-composer-input-row [contenteditable='true'], .portal-composer-input-row textarea")
          ?.focus();
      });
    },
    [aui, t]
  );
  return { draft, notice };
}

export function PortalInlineVisualization(props: { filePath: string; label: ReactNode }) {
  const { filePath, label } = props;
  const activeThreadId = useContext(ActiveThreadIdContext);
  const { draft, notice: followUpNotice } = useComposerFollowUpDraft();
  const fillComposer = useCallback((followUp: InlineVisualizationFollowUp) => draft(followUp), [draft]);

  const contentPath =
    activeThreadId && filePath
      ? `/api/threads/${encodeURIComponent(activeThreadId)}/visualizations/content?${new URLSearchParams({ file: filePath }).toString()}`
      : "";
  return (
    <InlineVisualization
      contentPath={contentPath}
      storageKey={`${activeThreadId}:${filePath}`}
      label={label}
      onFollowUp={fillComposer}
      notice={followUpNotice}
    />
  );
}

export function AssistantMarkdownImage(props: {
  src?: string;
  alt?: string;
  className?: string;
  title?: string;
  [key: string]: unknown;
}) {
  const { locale, t } = usePortalI18n();
  const { src, alt, className, title, ...rest } = props;
  const activeThreadId = useContext(ActiveThreadIdContext);
  const messagePart = useMessagePartText();
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [failedSrc, setFailedSrc] = useState("");

  const previewPath = useMemo(() => {
    if (typeof src !== "string" || !src.trim()) return null;
    return resolveAssistantMarkdownImagePreviewPath({
      src,
      messageText: messagePart.text
    });
  }, [messagePart.text, src]);

  const resolvedSrc = useMemo(() => {
    const normalizedSrc = typeof src === "string" ? normalizeMarkdownAssetTarget(src) : "";
    if (!normalizedSrc) return "";
    if (/^(data|blob):/i.test(normalizedSrc) || isLikelyHttpUrl(normalizedSrc)) return normalizedSrc;
    if (!previewPath) return "";
    return buildAssistantContentFileUrl(previewPath, activeThreadId) ?? "";
  }, [activeThreadId, previewPath, src]);

  const caption = typeof alt === "string" ? alt.trim() : "";
  const imageTitle = typeof title === "string" ? title.trim() : "";
  const ariaLabel = caption || imageTitle || t("thread.openImage");

  useEffect(() => {
    if (!lightboxOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setLightboxOpen(false);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [lightboxOpen]);

  if (!resolvedSrc || failedSrc === resolvedSrc) {
    return (
      <span className="assistant-inline-image-unresolved">
        <ImageOffIcon size={14} aria-hidden="true" />
        <span>{caption ? `${t("thread.imageUnresolved")} · ${caption}` : t("thread.imageUnresolved")}</span>
        {isLikelyHttpUrl(resolvedSrc) ? (
          <a href={resolvedSrc} target="_blank" rel="noopener noreferrer">{t("thread.imageOpenOriginal")}</a>
        ) : null}
      </span>
    );
  }

  const image = (
    <img
      {...rest}
      className={className ? `assistant-inline-image-element ${className}` : "assistant-inline-image-element"}
      src={resolvedSrc}
      alt={caption}
      title={imageTitle || undefined}
      loading="lazy"
      onError={() => setFailedSrc(resolvedSrc)}
    />
  );

  return (
    <span className="assistant-inline-image-card">
      <button
        type="button"
        className="assistant-inline-image-trigger"
        aria-label={ariaLabel}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setLightboxOpen(true);
        }}
      >
        {image}
      </button>
      {caption ? <span className="assistant-inline-image-caption">{caption}</span> : null}
      {lightboxOpen && typeof document !== "undefined"
        ? createPortal(
            <div
              className="assistant-image-lightbox"
              role="dialog"
              aria-modal="true"
              aria-label={ariaLabel}
              onClick={() => setLightboxOpen(false)}
            >
              <button
                type="button"
                className="assistant-image-lightbox-close"
                aria-label={t("thread.closeImage")}
                onClick={() => setLightboxOpen(false)}
              >
                ×
              </button>
              <figure className="assistant-image-lightbox-figure" onClick={(event) => event.stopPropagation()}>
                <img className="assistant-image-lightbox-image" src={resolvedSrc} alt={caption} />
                {caption || imageTitle ? (
                  <figcaption className="assistant-image-lightbox-caption">{caption || imageTitle}</figcaption>
                ) : null}
              </figure>
            </div>,
            document.body
          )
        : null}
    </span>
  );
}

export function AssistantMarkdownLink(props: {
  href?: string;
  className?: string;
  children?: ReactNode;
  [key: string]: unknown;
}) {
  const { t } = usePortalI18n();
  const { href, className, children, ...rest } = props;
  const requestPreview = useContext(PreviewRequestContext);
  const attachmentWorkspaceFiles = useContext(AttachmentWorkspaceFilesContext);
  const activeThreadId = useContext(ActiveThreadIdContext);
  const fileCitation = typeof href === "string" ? parseCodexFileCitationHref(href) : null;
  if (fileCitation) {
    const previewPath = codexFileCitationPreviewPath(fileCitation);
    return (
      <a
        className={["assistant-markdown-link", "assistant-markdown-file-citation", className].filter(Boolean).join(" ")}
        href={href}
        aria-label={t("thread.fileSource", { id: fileCitation.id, name: fileCitation.displayName })}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          requestPreview(
            previewPath,
            workspaceFilePreviewOptions(attachmentWorkspaceFiles, fileCitation.displayName)
          );
        }}
        {...rest}
      >
        <FileIcon size={13} aria-hidden="true" />
        <span>{children}</span>
      </a>
    );
  }
  const inlineVisualizationPath = resolveInlineVisualizationFile(href);
  if (inlineVisualizationPath) {
    return <PortalInlineVisualization filePath={inlineVisualizationPath} label={children} />;
  }
  const previewPath = typeof href === "string" ? resolveThreadPreviewPathFromHref(href, activeThreadId) : null;
  const linkBehavior =
    typeof href === "string" && !previewPath
      ? classifyAssistantLinkHref(href, window.location.href)
      : null;
  if (!previewPath && linkBehavior === "blocked") {
    return <span className={className}>{children}</span>;
  }
  const linkLabel = flattenNodeText(children).trim();
  const previewPathForRequest = previewPath ? derivePreviewPathWithLabelAnchor(previewPath, linkLabel) : "";
  const opensInNewTab = linkBehavior === "new-tab";
  const classes = ["assistant-markdown-link", previewPath ? "assistant-markdown-file-link" : "", className]
    .filter(Boolean)
    .join(" ");
  const LinkGlyph = previewPath ? FileIcon : opensInNewTab ? ExternalLinkIcon : LinkIcon;
  return (
    <a
      className={classes}
      href={href}
      {...rest}
      target={opensInNewTab ? "_blank" : undefined}
      rel={opensInNewTab ? "noopener noreferrer" : undefined}
      title={opensInNewTab ? t("thread.opensNewTab") : undefined}
      aria-label={opensInNewTab && linkLabel ? t("thread.linkNewTab", { label: linkLabel }) : undefined}
      onClick={
        previewPath
          ? (event) => {
              event.preventDefault();
              event.stopPropagation();
              requestPreview(
                previewPathForRequest,
                workspaceFilePreviewOptions(attachmentWorkspaceFiles, linkLabel)
              );
            }
          : undefined
      }
    >
      <LinkGlyph size={15} aria-hidden="true" />
      <span>{children}</span>
    </a>
  );
}

/**
 * A card `Figure` loads only what a Markdown image in the same reply could:
 * knowledge-base and conversation image files, never web URLs.
 */
const A2UI_VIDEO_EXTENSIONS = new Set(["mp4", "webm", "mov", "m4v", "ogv"]);
const A2UI_AUDIO_EXTENSIONS = new Set(["mp3", "wav", "m4a", "aac", "ogg", "oga", "flac", "opus"]);

function useA2uiImageResolver() {
  const activeThreadId = useContext(ActiveThreadIdContext);
  const messagePart = useMessagePartText();
  return useCallback(
    (src: string, kind: "image" | "video" | "audio") => {
      const previewPath = resolveAssistantMarkdownImagePreviewPath({ src, messageText: messagePart.text });
      if (!previewPath) return null;
      const extension = fileExtensionFromPreviewPath(previewPath);
      const allowed = kind === "image" ? IMAGE_FILE_EXTENSIONS : kind === "video" ? A2UI_VIDEO_EXTENSIONS : A2UI_AUDIO_EXTENSIONS;
      if (!allowed.has(extension)) return null;
      return buildAssistantContentFileUrl(previewPath, activeThreadId);
    },
    [activeThreadId, messagePart.text]
  );
}

function PortalA2uiBlock(props: { code: string; complete: boolean }) {
  const { draft, notice } = useComposerFollowUpDraft();
  const resolveImage = useA2uiImageResolver();
  const activeThreadId = useContext(ActiveThreadIdContext);
  const onInteraction = useCallback(
    (interaction: A2uiInteraction) => trackLiveCardsEvent({ ...interaction, thread_id: activeThreadId || null }),
    [activeThreadId]
  );
  return (
    <A2uiBlock
      code={props.code}
      complete={props.complete}
      mode="interactive"
      onFollowUp={draft}
      notice={notice}
      resolveImage={resolveImage}
      renderLink={AssistantMarkdownLink}
      onInteraction={onInteraction}
    />
  );
}

function EmptyCodeHeader() {
  return null;
}

/** Draws a diagram only once its code block is finished, not on every streamed word. */
function PortalMermaidBlock({ code }: { code: string }) {
  const { locale } = usePortalI18n();
  const part = useMessagePartText();
  const complete = part.status?.type !== "running" || isCodeBlockFinished(part.text, code);
  return <MarkdownMermaidBlock code={code} complete={complete} locale={locale === "zh-CN" ? "zh" : "en"} />;
}

const PORTAL_COMPONENTS_BY_LANGUAGE = {
  mermaid: { CodeHeader: EmptyCodeHeader, SyntaxHighlighter: PortalMermaidBlock },
  [A2UI_FENCE_LANGUAGE]: {
    CodeHeader: EmptyCodeHeader,
    SyntaxHighlighter: (props: { code: string }) => <PortalA2uiBlock code={props.code} complete />
  },
  [A2UI_PENDING_FENCE_LANGUAGE]: {
    CodeHeader: EmptyCodeHeader,
    SyntaxHighlighter: (props: { code: string }) => <PortalA2uiBlock code={props.code} complete={false} />
  }
};

export const AssistantMarkdownText = makeMarkdownText({
  smooth: false,
  preprocess: preprocessAssistantMarkdown,
  urlTransform: assistantMarkdownUrlTransform,
  rehypePlugins: MARKDOWN_REHYPE_PLUGINS,
  remarkPlugins: MARKDOWN_REMARK_PLUGINS,
  componentsByLanguage: PORTAL_COMPONENTS_BY_LANGUAGE,
  components: {
    CodeHeader: EmptyCodeHeader,
    SyntaxHighlighter: PortalCodeBlock,
    table: PortalMarkdownTable as any,
    a: AssistantMarkdownLink as any,
    img: AssistantMarkdownImage as any
  }
});
