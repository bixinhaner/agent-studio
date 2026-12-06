import path from "node:path";
import { fileURLToPath } from "node:url";

import { isInternalPortalActor } from "../auth/portal-audience.js";

/**
 * A2UI cards in portal replies (pilot).
 *
 * Announced as a general presentation layer: the model puts the structured part
 * of an answer (tables, charts, metrics, steps, callouts, forms) in one card.
 *
 * The capability is announced to the model only on the portal chat path and only
 * for actors that A2UI_PORTAL_ACCESS lets in, by one hidden runtime-context line
 * per turn. Nothing is mounted into Codex homes, so runtime fingerprints, other
 * users and the DingTalk, Zendesk, CREST and API channels are unaffected.
 *
 * A2UI_PORTAL_ACCESS: comma-separated tokens; empty or "off" disables it.
 *   all       every portal user
 *   internal  internal-organization users (and brand employees)
 *   <id>      a specific user id
 */
export type A2uiPortalActor = {
  id: string;
  userType?: string | null;
  organizationType?: string | null;
  membershipType?: string | null;
};

export type A2uiPortalAccess = { all: boolean; internal: boolean; userIds: Set<string> };

const moduleDir = path.dirname(fileURLToPath(import.meta.url));

/** runtime-skills/a2ui inside the active release (dist/a2ui → ../../runtime-skills/a2ui). */
export const A2UI_SKILL_DIR = path.resolve(moduleDir, "..", "..", "runtime-skills", "a2ui");

export function parseA2uiPortalAccess(raw: string | undefined): A2uiPortalAccess {
  const access: A2uiPortalAccess = { all: false, internal: false, userIds: new Set() };
  for (const token of (raw ?? "").split(",").map((part) => part.trim()).filter(Boolean)) {
    const lowered = token.toLowerCase();
    if (lowered === "off" || lowered === "none") return { all: false, internal: false, userIds: new Set() };
    if (lowered === "all") access.all = true;
    else if (lowered === "internal") access.internal = true;
    else access.userIds.add(token);
  }
  return access;
}

export function isA2uiEnabledForPortalActor(access: A2uiPortalAccess, actor: A2uiPortalActor): boolean {
  if (access.all) return true;
  if (access.userIds.has(actor.id)) return true;
  return access.internal && isInternalPortalActor(actor);
}

export function a2uiPortalRuntimeHint(skillDir: string = A2UI_SKILL_DIR): string {
  return [
    "A2UI renderer: available in this portal chat (A2UI v1.0, Agent Studio catalog). The portal renders an A2UI Express block, written between literal <a2ui> and </a2ui> lines, as a native card inside your answer: tables, charts, metric tiles, timelines, callouts, key-value sheets, code blocks, buttons and form fields.",
    "Present the substance of every answer that has structure as one card: comparisons and options, numbers and trends, steps and procedures, plans and schedules, specs and parameters, statuses, risks, troubleshooting, or several parallel points. Choose the components that fit the content; there is no fixed template.",
    "When the answer turns on a few key numbers (a rate, capacity, power, count, cost, before/after), open the card with a Row of Metric tiles for them; when you have a series of real values (over time, per site, per band), add a Chart.",
    "Open with one or two sentences of Markdown that answer directly, put the structure in the card instead of Markdown bullets or tables, and do not repeat the card's content in Markdown.",
    "Skip the card only for one- or two-sentence replies, casual chat, translations or rewrites of the user's text, and long prose the user will copy as a whole (emails, articles, documents, code files).",
    `If you have not read it in this conversation, read ${path.join(skillDir, "SKILL.md")} before your first card; validate each block once with: node ${path.join(skillDir, "scripts", "validate-a2ui.mjs")} - <<'A2UI' … A2UI.`
  ].join(" ");
}

/** Hidden runtime hints for one portal turn: empty unless the actor is in the pilot. */
export function portalA2uiRuntimeHints(
  actor: A2uiPortalActor,
  raw: string | undefined = process.env.A2UI_PORTAL_ACCESS
): string[] {
  return isA2uiEnabledForPortalActor(parseA2uiPortalAccess(raw), actor) ? [a2uiPortalRuntimeHint()] : [];
}
