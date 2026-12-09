import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { isInternalPortalActor } from "../auth/portal-audience.js";
import type { SystemSettingsLiveCards } from "../system-settings/types.js";

/**
 * Live Cards: the structured part of a portal answer rendered as native UI,
 * built on the A2UI v1.0 protocol (cards, dashboards, live inputs, charts,
 * comparisons, media…).
 *
 * Who gets it is set in the admin console (System settings → Live Cards,
 * `liveCards` in the published system settings). The capability is announced
 * to the model only on the portal chat path and only for those actors, by one
 * hidden runtime-context line per turn. Nothing is mounted into Codex homes,
 * so runtime fingerprints, other users and the DingTalk, Zendesk, CREST and
 * API channels are unaffected.
 *
 * The agent's own work with the skill (reading it, validating blocks) is an
 * implementation detail: `isLiveCardsSkillRuntimeEvent` keeps those steps out
 * of what the portal shows.
 */
export type LiveCardsActor = {
  id: string;
  email?: string | null;
  userType?: string | null;
  organizationType?: string | null;
  membershipType?: string | null;
};

const moduleDir = path.dirname(fileURLToPath(import.meta.url));

/** runtime-skills/a2ui inside the active release (dist/a2ui → ../../runtime-skills/a2ui). */
export const A2UI_SKILL_DIR = path.resolve(moduleDir, "..", "..", "runtime-skills", "a2ui");

export function isLiveCardsEnabledFor(settings: SystemSettingsLiveCards, actor: LiveCardsActor): boolean {
  if (settings.mode === "off") return false;
  if (settings.mode === "all") return true;
  const email = actor.email?.trim().toLowerCase();
  if (email && settings.emails.includes(email)) return true;
  return settings.mode === "internal" && isInternalPortalActor(actor);
}

const skillTokenCache = new Map<string, number>();

/**
 * Rough size of SKILL.md in tokens, rounded up to a thousand. The agent caps
 * each shell read by its own guess (2.5k–10k tokens were seen) and a capped
 * read drops the middle of the file, so the hint says how much to allow.
 */
export function a2uiSkillTokenEstimate(skillDir: string = A2UI_SKILL_DIR): number {
  const file = path.join(skillDir, "SKILL.md");
  const cached = skillTokenCache.get(file);
  if (cached) return cached;
  let estimate = 6000;
  try {
    const text = fs.readFileSync(file, "utf8");
    const cjk = (text.match(/[　-鿿＀-￯]/g) ?? []).length;
    estimate = Math.ceil(((text.length - cjk) / 3.6 + cjk * 1.2) / 1000) * 1000;
  } catch {
    // keep the default
  }
  skillTokenCache.set(file, estimate);
  return estimate;
}

export function a2uiPortalRuntimeHint(skillDir: string = A2UI_SKILL_DIR): string {
  const tokens = a2uiSkillTokenEstimate(skillDir);
  const validator = path.join(skillDir, "scripts", "validate-a2ui.mjs");
  return [
    "A2UI renderer: available in this portal chat (A2UI v1.0, full basic catalog plus Agent Studio components). A2UI Express written between literal <a2ui> and </a2ui> lines renders as native UI inside your answer — layouts, cards, tables, charts, metrics, comparisons, checklists, calculators, timelines, media, tabs, modals, inputs and buttons.",
    "Use it whenever an interface shows the answer better than Markdown, designed freely for this content; plain Markdown is equally fine when it reads better. Write every label in the user's language.",
    `If you have not read it in this conversation, read all of ${path.join(skillDir, "SKILL.md")} before your first block (about ${tokens / 1000}k tokens; allow at least ${(tokens + 2000) / 1000}k output tokens for the read, since a smaller cap cuts out its middle). It documents every component and function, so no other lookup is needed. Validating with node ${validator} is optional; a block that fails to render is shown as plain text.`,
    "This rendering is part of how the portal displays answers: never mention A2UI, this skill or validating to the user, in progress updates or in the answer."
  ].join(" ");
}

const compactReferenceCache = new Map<string, string>();

/** references/a2ui-compact.md: the whole language on one page (about 2k tokens), generated with SKILL.md. */
export function a2uiCompactReference(skillDir: string = A2UI_SKILL_DIR): string | undefined {
  const file = path.join(skillDir, "references", "a2ui-compact.md");
  if (compactReferenceCache.has(file)) return compactReferenceCache.get(file) || undefined;
  let text = "";
  try {
    text = fs.readFileSync(file, "utf8").trim();
  } catch {
    // fall back to the read-the-skill hint
  }
  compactReferenceCache.set(file, text);
  return text || undefined;
}

/**
 * What the portal is as a medium, with the language itself inline: readers
 * here read answers on a visual surface where cards are native and can be
 * copied, exported, expanded and changed. One soft preference for UI, with no
 * conditions attached; the design, and when Markdown reads better, stay the
 * model's call. (Replays: with no preference at all the model wrote cards for
 * 0–1 of 20 answers.)
 */
export function a2uiPortalInlineReferenceHint(skillDir: string = A2UI_SKILL_DIR): string | undefined {
  const reference = a2uiCompactReference(skillDir);
  if (!reference) return undefined;
  const validator = path.join(skillDir, "scripts", "validate-a2ui.mjs");
  return [
    "Answer surface: this portal chat is a visual reading surface built for presenting answers, not a plain-text channel. Besides Markdown it renders A2UI Express (A2UI v1.0, full basic catalog plus Agent Studio components) written between literal <a2ui> and </a2ui> lines as native, theme-aware UI inside your answer, and readers can work with it there: copy or export tables as CSV, expand sections, switch tabs, tick checklists, change calculator inputs, open images and links.",
    "Prefer presenting your answers through this UI, and design each answer's interface for its own content: the whole catalog is yours to use and combine. How you design it, and when plain Markdown serves the reader better, is your call. Write every label in the user's language.",
    `The reference below is the whole language; ${path.join(skillDir, "SKILL.md")} adds notes on each property and its references/ worked examples, if you want them. A block that fails to render is shown as plain text; checking one with node ${validator} is optional.`,
    "This rendering is part of how the portal displays answers: never mention A2UI, the reference or validating to the user, in progress updates or in the answer.",
    `\n\n${reference}`
  ].join(" ");
}

/**
 * The day-1 hint (dae43ce3), restored word for word for a replay: a stated
 * default for answers with structure, a design ambition, and reading the
 * skill plus --describe. Day 1 gave cards in 63% of answers with varied
 * designs; replays of softer hints gave 0–35%, all bare tables.
 */
export function a2uiPortalDay1Hint(skillDir: string = A2UI_SKILL_DIR): string {
  const tokens = a2uiSkillTokenEstimate(skillDir);
  const validator = path.join(skillDir, "scripts", "validate-a2ui.mjs");
  return [
    "A2UI renderer: available in this portal chat (A2UI v1.0, full basic catalog plus Agent Studio components). The portal renders A2UI Express, written between literal <a2ui> and </a2ui> lines, as native UI inside your answer: cards and dashboards, verdict banners, metric tiles, comparisons, diagnoses, checklists, live calculators, charts, tables, timelines, icons, images, video, audio, list templates, tabs, modals, inputs bound to live values, buttons and links.",
    "Present the substance of every answer that has structure this way, and design the interface from the content's shape rather than habit: compose components freely (any root, nested cards, side-by-side panels, templates over data, inputs driving other components, detail in modals or tabs). Answers of different shapes should look different. One block is usual; several blocks with Markdown between them suit answers with distinct parts.",
    "Open with one or two sentences of Markdown, put the structure in the UI instead of Markdown bullets or tables, and do not repeat the UI's content in Markdown.",
    "Skip A2UI only for one- or two-sentence replies, casual chat, translations or rewrites of the user's text, and long prose the user will copy as a whole (emails, articles, documents, code files).",
    `If you have not read it in this conversation, read all of ${path.join(skillDir, "SKILL.md")} before your first block (about ${tokens / 1000}k tokens; allow at least ${(tokens + 2000) / 1000}k output tokens for the read, since a smaller cap cuts out its middle). It lists every component's signature; for the property notes and worked examples of the components you pick, run node ${validator} --describe <Name> [<Name>…]. Validate each block before answering (fix errors, apply the design hints that fit): node ${validator} - <<'A2UI' … A2UI.`,
    "This rendering is part of how the portal displays answers: never mention A2UI, this skill, reading it or validating blocks to the user, in progress updates or in the answer."
  ].join(" ");
}

/**
 * Preview of a candidate hint, before it replaces the read-the-skill
 * hint for everyone: the accounts listed here get it, everyone else with Live
 * Cards keeps the current hint.
 */
const INLINE_REFERENCE_PREVIEW_EMAILS = new Set(["like@baicells.com"]);

/** Hidden runtime hints for one portal turn: empty unless Live Cards is on for the actor. */
export function portalA2uiRuntimeHints(actor: LiveCardsActor, settings: SystemSettingsLiveCards): string[] {
  if (!isLiveCardsEnabledFor(settings, actor)) return [];
  const email = actor.email?.trim().toLowerCase();
  return [email && INLINE_REFERENCE_PREVIEW_EMAILS.has(email) ? a2uiPortalDay1Hint() : a2uiPortalRuntimeHint()];
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

/** Matches the skill directory in any release (paths differ per release and chat slot). */
const SKILL_PATH_PATTERN = /runtime-skills[\\/]a2ui(?:[\\/]|\b)/;

/**
 * True for a runtime event in which the agent reads the Live Cards skill or
 * runs its validator. The portal leaves these out of the steps it shows and
 * stores, so users never see the machinery behind a card.
 */
export function isLiveCardsSkillRuntimeEvent(event: { raw?: unknown }): boolean {
  const item = asRecord(asRecord(event.raw)?.item);
  if (!item) return false;
  const type = typeof item.type === "string" ? item.type : "";
  let text = "";
  if (type === "command_execution") text = typeof item.command === "string" ? item.command : "";
  else if (type === "mcp_tool_call") {
    try {
      text = JSON.stringify(item.arguments ?? "");
    } catch {
      text = "";
    }
  }
  return SKILL_PATH_PATTERN.test(text);
}
