import { Fragment } from "react";

import { usePortalI18n } from "../i18n";
import type { PortalWorkspaceTaskMatch } from "../workspace";

export type HighlightPart = { text: string; hit: boolean };

/** Splits `text` around every case-insensitive occurrence of `query`. */
export function splitHighlight(text: string, query: string): HighlightPart[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return [{ text, hit: false }];
  const haystack = text.toLocaleLowerCase();
  // Lower-casing can change length for a few scripts; fall back to no highlight then.
  if (haystack.length !== text.length) return [{ text, hit: false }];
  const parts: HighlightPart[] = [];
  let from = 0;
  for (let at = haystack.indexOf(needle); at >= 0; at = haystack.indexOf(needle, from)) {
    if (at > from) parts.push({ text: text.slice(from, at), hit: false });
    parts.push({ text: text.slice(at, at + needle.length), hit: true });
    from = at + needle.length;
  }
  if (from < text.length) parts.push({ text: text.slice(from), hit: false });
  return parts;
}

/** The message text a content search hit, with who said it and the query marked. */
export function WorkspaceSearchSnippet(props: { match: PortalWorkspaceTaskMatch; query: string }) {
  const { t } = usePortalI18n();
  const { match } = props;
  const role = match.role === "assistant" ? t("workspace.searchMatchAssistant") : t("workspace.searchMatchUser");
  return (
    <span className="workspace-task-snippet">
      <span className="workspace-task-snippet-role">{role}</span>
      <span className="workspace-task-snippet-text">
        {match.clipped_start ? "…" : null}
        {splitHighlight(match.snippet, props.query).map((part, index) => (
          <Fragment key={index}>{part.hit ? <mark>{part.text}</mark> : part.text}</Fragment>
        ))}
        {match.clipped_end ? "…" : null}
      </span>
    </span>
  );
}
