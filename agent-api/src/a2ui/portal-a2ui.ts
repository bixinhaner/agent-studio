import path from "node:path";
import { fileURLToPath } from "node:url";

import { isInternalPortalActor } from "../auth/portal-audience.js";

/**
 * A2UI cards in portal replies (pilot).
 *
 * Announced as a general presentation layer: the model designs the structured
 * part of an answer as native UI composed from the full A2UI v1.0 catalog.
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
    "A2UI renderer: available in this portal chat (A2UI v1.0, full basic catalog plus Agent Studio components). The portal renders A2UI Express, written between literal <a2ui> and </a2ui> lines, as native UI inside your answer: cards and dashboards, verdict banners, metric tiles, comparisons, diagnoses, checklists, live calculators, charts, tables, timelines, icons, images, video, audio, list templates, tabs, modals, inputs bound to live values, buttons and links.",
    "Present the substance of every answer that has structure this way, and design the interface from the content's shape rather than habit: compose components freely (any root, nested cards, side-by-side panels, templates over data, inputs driving other components, detail in modals or tabs). Answers of different shapes should look different. One block is usual; several blocks with Markdown between them suit answers with distinct parts.",
    "Open with one or two sentences of Markdown, put the structure in the UI instead of Markdown bullets or tables, and do not repeat the UI's content in Markdown.",
    "Skip A2UI only for one- or two-sentence replies, casual chat, translations or rewrites of the user's text, and long prose the user will copy as a whole (emails, articles, documents, code files).",
    `If you have not read it in this conversation, read ${path.join(skillDir, "SKILL.md")} before your first block (its references/a2ui-gallery.md has more examples); validate each block with (fix errors, apply the design hints that fit): node ${path.join(skillDir, "scripts", "validate-a2ui.mjs")} - <<'A2UI' … A2UI.`
  ].join(" ");
}

/** Hidden runtime hints for one portal turn: empty unless the actor is in the pilot. */
export function portalA2uiRuntimeHints(
  actor: A2uiPortalActor,
  raw: string | undefined = process.env.A2UI_PORTAL_ACCESS
): string[] {
  return isA2uiEnabledForPortalActor(parseA2uiPortalAccess(raw), actor) ? [a2uiPortalRuntimeHint()] : [];
}
