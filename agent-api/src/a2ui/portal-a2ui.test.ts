import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { createDefaultSystemSettingsPayload, normalizeSystemSettingsPayload } from "../system-settings/types.js";
import {
  A2UI_SKILL_DIR,
  a2uiPortalDay1Hint,
  a2uiPortalInlineReferenceHint,
  a2uiPortalRuntimeHint,
  isLiveCardsEnabledFor,
  isLiveCardsSkillRuntimeEvent,
  portalA2uiRuntimeHints
} from "./portal-a2ui.js";

const internalUser = { id: "u-internal", email: "In@Example.com", userType: "internal_user", organizationType: "internal" };
const externalUser = { id: "u-external", email: "out@customer.com", userType: "external_user", organizationType: "customer" };

describe("Live Cards audience", () => {
  it("is off for everyone when the mode is off, even for listed users", () => {
    const settings = { mode: "off" as const, emails: ["in@example.com"] };
    expect(portalA2uiRuntimeHints(internalUser, settings)).toEqual([]);
  });

  it("supports listed users, internal users plus the list, and everyone", () => {
    const listed = { mode: "selected" as const, emails: ["in@example.com"] };
    expect(isLiveCardsEnabledFor(listed, internalUser)).toBe(true);
    expect(isLiveCardsEnabledFor(listed, externalUser)).toBe(false);
    const internal = { mode: "internal" as const, emails: ["out@customer.com"] };
    expect(isLiveCardsEnabledFor(internal, internalUser)).toBe(true);
    expect(isLiveCardsEnabledFor(internal, externalUser)).toBe(true);
    expect(isLiveCardsEnabledFor({ mode: "internal", emails: [] }, externalUser)).toBe(false);
    expect(isLiveCardsEnabledFor({ mode: "all", emails: [] }, externalUser)).toBe(true);
  });

  it("defaults to the pilot user and fills the section into settings published before it existed", () => {
    expect(createDefaultSystemSettingsPayload().liveCards).toEqual({ mode: "selected", emails: ["like@baicells.com"] });
    const legacy = { ...createDefaultSystemSettingsPayload() } as Record<string, unknown>;
    delete legacy.liveCards;
    expect(normalizeSystemSettingsPayload(legacy).liveCards.mode).toBe("selected");
  });

  it("points the model at the release's skill and the optional validator, without prescribing a form", () => {
    const hint = portalA2uiRuntimeHints(internalUser, { mode: "all", emails: [] });
    expect(hint).toHaveLength(1);
    expect(hint[0]).toBe(a2uiPortalRuntimeHint());
    expect(hint[0]).toContain(path.join(A2UI_SKILL_DIR, "SKILL.md"));
    expect(hint[0]).toMatch(/about \d+k tokens; allow at least \d+k output tokens/);
    expect(hint[0]).toContain(path.join(A2UI_SKILL_DIR, "scripts", "validate-a2ui.mjs"));
    expect(hint[0]).not.toContain("--describe");
    expect(hint[0]).toContain("optional");
    expect(hint[0]).toContain("plain Markdown is equally fine");
    expect(hint[0]).toContain("never mention A2UI");
  });

  it("previews the day-1 hint for listed accounts while everyone else keeps the current hint", () => {
    const [hint] = portalA2uiRuntimeHints({ ...internalUser, email: "Like@Baicells.com" }, { mode: "all", emails: [] });
    expect(hint).toBe(a2uiPortalDay1Hint());
    expect(hint).toContain("Present the substance of every answer that has structure this way");
    expect(hint).toContain("Answers of different shapes should look different");
    expect(hint).toContain(path.join(A2UI_SKILL_DIR, "SKILL.md"));
    expect(hint).toContain("--describe");
    expect(hint).toContain("never mention A2UI");
    expect(portalA2uiRuntimeHints(internalUser, { mode: "all", emails: [] })[0]).toBe(a2uiPortalRuntimeHint());
  });

  it("keeps the inline-reference hint available: the medium described, a soft preference without conditions, the language in context", () => {
    const hint = a2uiPortalInlineReferenceHint()!;
    expect(hint).toContain("Table(columns, rows, caption?, highlight?, highlightLabel?)");
    expect(hint).toContain("Diagnosis(items, title?, checkLabel?, fixLabel?)");
    expect(hint).toContain(path.join(A2UI_SKILL_DIR, "SKILL.md"));
    expect(hint).toContain("optional");
    expect(hint).toContain("visual reading surface");
    expect(hint).toContain("Prefer presenting your answers through this UI");
    expect(hint).toContain("design each answer's interface for its own content");
    expect(hint).toContain("is your call");
    expect(hint).toContain("never mention A2UI");
    expect(hint).not.toMatch(/equally fine|whenever|by default|read all of|has structure|Skip A2UI/);
    // Everyone else keeps the read-the-skill hint until the preview is rolled out.
    expect(portalA2uiRuntimeHints(internalUser, { mode: "all", emails: [] })[0]).toBe(a2uiPortalRuntimeHint());
    // Without the generated reference the listed account falls back to the same hint.
    expect(a2uiPortalInlineReferenceHint("/nonexistent")).toBeUndefined();
  });

  it("the skill files exist where the hint says (src and dist share the relative path)", () => {
    expect(fs.existsSync(path.join(A2UI_SKILL_DIR, "SKILL.md"))).toBe(true);
    expect(fs.existsSync(path.join(A2UI_SKILL_DIR, "scripts", "validate-a2ui.mjs"))).toBe(true);
    expect(fs.existsSync(path.join(A2UI_SKILL_DIR, "references", "a2ui-compact.md"))).toBe(true);
  });
});

describe("Live Cards skill steps stay out of the portal", () => {
  const command = (text: string) => ({ raw: { type: "item.completed", item: { type: "command_execution", command: text } } });

  it("recognises reading the skill and running its validator in any release", () => {
    expect(isLiveCardsSkillRuntimeEvent(command(`/bin/bash -lc 'cat ${path.join(A2UI_SKILL_DIR, "SKILL.md")}'`))).toBe(true);
    expect(isLiveCardsSkillRuntimeEvent(command("node /usr/local/agent-studio/releases/x/agent-api/runtime-skills/a2ui/scripts/validate-a2ui.mjs - <<'A2UI'"))).toBe(true);
    expect(isLiveCardsSkillRuntimeEvent({ raw: { item: { type: "mcp_tool_call", arguments: { path: "/r/runtime-skills/a2ui/SKILL.md" } } } })).toBe(true);
  });

  it("leaves every other step visible", () => {
    expect(isLiveCardsSkillRuntimeEvent(command("rg -n Nova246 /data/knowledge-sets"))).toBe(false);
    expect(isLiveCardsSkillRuntimeEvent(command("cat /skills/a2ui-notes/SKILL.md"))).toBe(false);
    expect(isLiveCardsSkillRuntimeEvent({ raw: { item: { type: "agent_message", text: "runtime-skills/a2ui" } } })).toBe(false);
    expect(isLiveCardsSkillRuntimeEvent({})).toBe(false);
  });
});
