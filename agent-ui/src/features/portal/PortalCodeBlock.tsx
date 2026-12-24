import { useEffect, useMemo, useState } from "react";
import { CheckIcon, CopyIcon, WrapTextIcon } from "lucide-react";
import type { SyntaxHighlighterProps } from "@assistant-ui/react-markdown";
import { type PortalMessageKey, usePortalI18n } from "./i18n";

type Highlighter = typeof import("highlight.js/lib/common").default;

/** Longer code stays plain: colouring it would hold up the page. */
const HIGHLIGHT_LIMIT = 40_000;
const PLAIN_LANGUAGES = new Set(["", "unknown", "text", "txt", "plaintext", "plain"]);

let highlighter: Highlighter | undefined;
let highlighterPromise: Promise<Highlighter | undefined> | undefined;

function loadHighlighter(): Promise<Highlighter | undefined> {
  highlighterPromise ??= import("highlight.js/lib/common").then(
    (module) => (highlighter = module.default),
    () => {
      highlighterPromise = undefined;
      return undefined;
    }
  );
  return highlighterPromise;
}

/** Whether the closing fence of the block holding `code` has arrived in a streamed answer. */
export function isCodeBlockFinished(answer: string, code: string): boolean {
  const body = code.replace(/\n$/, "");
  if (!body.trim()) return false;
  for (let index = answer.indexOf(body); index >= 0; index = answer.indexOf(body, index + 1)) {
    if (/^[ \t]*\r?\n[ \t]*(?:`{3,}|~{3,})/.test(answer.slice(index + body.length, index + body.length + 200))) return true;
  }
  return false;
}

export function codeLanguageLabel(language: string, t: (key: PortalMessageKey) => string): string {
  const name = language.trim().toLowerCase();
  if (!name || name === "unknown") return t("code.label");
  if (PLAIN_LANGUAGES.has(name)) return t("code.text");
  return name;
}

/** A code block in a portal answer: language, line wrap and copy above highlighted code. */
export function PortalCodeBlock({ language, code }: Pick<SyntaxHighlighterProps, "language" | "code">) {
  const { t } = usePortalI18n();
  const source = code.replace(/\n$/, "");
  const name = language.trim().toLowerCase();
  const wantsHighlight = !PLAIN_LANGUAGES.has(name) && source.length <= HIGHLIGHT_LIMIT;
  const [ready, setReady] = useState(() => Boolean(highlighter));
  const [wrap, setWrap] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!wantsHighlight || ready) return;
    let active = true;
    void loadHighlighter().then((loaded) => active && loaded && setReady(true));
    return () => {
      active = false;
    };
  }, [ready, wantsHighlight]);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  // highlight.js escapes the code itself; its output holds only <span class="hljs-…">.
  const html = useMemo(() => {
    if (!ready || !wantsHighlight || !highlighter?.getLanguage(name)) return "";
    try {
      return highlighter.highlight(source, { language: name, ignoreIllegals: true }).value;
    } catch {
      return "";
    }
  }, [name, ready, source, wantsHighlight]);

  return (
    <div className={wrap ? "portal-code-block is-wrapped" : "portal-code-block"}>
      <div className="portal-code-block-bar">
        <span className="portal-code-block-language">{codeLanguageLabel(language, t)}</span>
        <button type="button" aria-pressed={wrap} onClick={() => setWrap((value) => !value)}>
          <WrapTextIcon size={14} aria-hidden="true" />
          {t("code.wrap")}
        </button>
        <button
          type="button"
          aria-label={copied ? t("code.copied") : t("code.copy")}
          title={t("code.copy")}
          onClick={() => void navigator.clipboard.writeText(source).then(() => setCopied(true), () => undefined)}
        >
          {copied ? <CheckIcon size={14} aria-hidden="true" /> : <CopyIcon size={14} aria-hidden="true" />}
        </button>
      </div>
      {/* Not assistant-ui's Pre/Code: those are memoized on the Markdown node and would keep the uncoloured code. */}
      <pre className="aui-md-pre" tabIndex={0}>
        {html ? <code dangerouslySetInnerHTML={{ __html: html }} /> : <code>{source}</code>}
      </pre>
    </div>
  );
}
