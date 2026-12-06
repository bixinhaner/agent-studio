import path from "node:path";
import { fileURLToPath } from "node:url";

import { isInternalPortalActor } from "../auth/portal-audience.js";

/**
 * A2UI cards in portal replies (pilot).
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
    "A2UI renderer: available in this portal chat (A2UI v1.0, Agent Studio card catalog).",
    "When the user has to choose, fill in, tick off or compare a few things, you may add one interactive card to your Markdown answer as an A2UI Express block between literal <a2ui> and </a2ui> lines; the text around it must still answer on its own.",
    `Before writing your first card in this conversation, read ${path.join(skillDir, "SKILL.md")} and follow it, and validate every block with: node ${path.join(skillDir, "scripts", "validate-a2ui.mjs")} - <<'A2UI' … A2UI.`,
    "Plain answers stay plain Markdown; charts, maps and simulations stay with the visualize skill."
  ].join(" ");
}

/** Hidden runtime hints for one portal turn: empty unless the actor is in the pilot. */
export function portalA2uiRuntimeHints(
  actor: A2uiPortalActor,
  raw: string | undefined = process.env.A2UI_PORTAL_ACCESS
): string[] {
  return isA2uiEnabledForPortalActor(parseA2uiPortalAccess(raw), actor) ? [a2uiPortalRuntimeHint()] : [];
}
