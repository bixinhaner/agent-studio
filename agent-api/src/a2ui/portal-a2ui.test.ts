import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  A2UI_SKILL_DIR,
  a2uiPortalRuntimeHint,
  isA2uiEnabledForPortalActor,
  parseA2uiPortalAccess,
  portalA2uiRuntimeHints
} from "./portal-a2ui.js";

const internalUser = { id: "u-internal", userType: "internal_user", organizationType: "internal" };
const externalUser = { id: "u-external", userType: "external_user", organizationType: "customer" };

describe("A2UI portal pilot gating", () => {
  it("is off unless A2UI_PORTAL_ACCESS lets the actor in", () => {
    expect(portalA2uiRuntimeHints(internalUser, undefined)).toEqual([]);
    expect(portalA2uiRuntimeHints(internalUser, "")).toEqual([]);
    expect(portalA2uiRuntimeHints(internalUser, "off")).toEqual([]);
    expect(portalA2uiRuntimeHints(internalUser, "off,all")).toEqual([]);
  });

  it("supports specific users, internal users and everyone", () => {
    expect(isA2uiEnabledForPortalActor(parseA2uiPortalAccess("u-internal"), internalUser)).toBe(true);
    expect(isA2uiEnabledForPortalActor(parseA2uiPortalAccess("u-internal"), externalUser)).toBe(false);
    expect(isA2uiEnabledForPortalActor(parseA2uiPortalAccess("internal"), internalUser)).toBe(true);
    expect(isA2uiEnabledForPortalActor(parseA2uiPortalAccess("internal"), externalUser)).toBe(false);
    expect(isA2uiEnabledForPortalActor(parseA2uiPortalAccess(" internal , u-external "), externalUser)).toBe(true);
    expect(isA2uiEnabledForPortalActor(parseA2uiPortalAccess("all"), externalUser)).toBe(true);
  });

  it("points the model at the release's skill and validator", () => {
    const hint = portalA2uiRuntimeHints(internalUser, "u-internal");
    expect(hint).toHaveLength(1);
    expect(hint[0]).toBe(a2uiPortalRuntimeHint());
    expect(hint[0]).toContain(path.join(A2UI_SKILL_DIR, "SKILL.md"));
    expect(hint[0]).toMatch(/about \d+k tokens, so allow at least \d+k output tokens/);
    expect(hint[0]).toContain(path.join(A2UI_SKILL_DIR, "scripts", "validate-a2ui.mjs"));
  });

  it("the skill files exist where the hint says (src and dist share the relative path)", () => {
    expect(fs.existsSync(path.join(A2UI_SKILL_DIR, "SKILL.md"))).toBe(true);
    expect(fs.existsSync(path.join(A2UI_SKILL_DIR, "scripts", "validate-a2ui.mjs"))).toBe(true);
  });
});
