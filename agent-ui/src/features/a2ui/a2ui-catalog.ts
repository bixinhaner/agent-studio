import { ExpressFormat } from "@a2ui/agent";
import type { CatalogApi } from "@a2ui/agent";
import { Catalog, type ComponentApi } from "@a2ui/web_core/catalog";
import { basicCatalog } from "@a2ui/web_core/catalogs/basic/v1";
import { PORTAL_A2UI_CATALOG_ID, PORTAL_A2UI_COMPONENT_NAMES, portalComponentsCatalogDocument } from "./a2ui-portal-components";

/**
 * The A2UI catalog agent-studio lets the model use: a slice of the v1.0 basic
 * catalog plus agent-studio's own presentation components
 * (`a2ui-portal-components.ts`), under one catalog id.
 *
 * Media components are left out: Icon needs the Material Icons font, which the
 * portal does not load, and Image/Video/AudioPlayer would load arbitrary remote
 * URLs inside a chat reply. `openUrl` is left out so a generated card can never
 * navigate the user away; Markdown links inside Text stay ordinary links.
 *
 * The same catalog drives three places that must agree: the skill the model
 * reads (runtime-skills/a2ui/SKILL.md), the validator script it runs, and the
 * compiler in the browser. `scripts/build-a2ui-skill.mjs` regenerates the first
 * two and a test fails when they drift from this file.
 */
export const A2UI_BASIC_COMPONENTS = [
  "Text",
  "Row",
  "Column",
  "List",
  "Card",
  "Tabs",
  "Modal",
  "Divider",
  "Button",
  "TextField",
  "CheckBox",
  "ChoicePicker",
  "Slider",
  "DateTimeInput"
] as const;

export const A2UI_ALLOWED_COMPONENTS = [...A2UI_BASIC_COMPONENTS, ...PORTAL_A2UI_COMPONENT_NAMES] as const;

// pluralize only matters for English-style plurals and would add a long
// signature to the skill.
export const A2UI_EXCLUDED_FUNCTIONS = ["openUrl", "pluralize"] as const;

export const A2UI_PROTOCOL_VERSION = "1.0";

export const A2UI_BASIC_CATALOG_ID = basicCatalog.id;

export const A2UI_PORTAL_CATALOG_ID = PORTAL_A2UI_CATALOG_ID;

export function a2uiAllowedFunctionNames(): string[] {
  return [...basicCatalog.functions.keys()].filter((name) => !(A2UI_EXCLUDED_FUNCTIONS as readonly string[]).includes(name));
}

let cachedComponentApis: ComponentApi[] | undefined;

/** Schemas of agent-studio's own components, read from their catalog document. */
export function portalComponentApis(): ComponentApi[] {
  if (!cachedComponentApis) {
    const catalog = Catalog.fromJson(portalComponentsCatalogDocument(), A2UI_PROTOCOL_VERSION);
    cachedComponentApis = [...catalog.components.values()];
  }
  return cachedComponentApis;
}

/**
 * Builds the portal catalog from the basic catalog. `extra` are the custom
 * components: their schemas for compiling, their implementations for
 * rendering.
 */
export function derivePortalCatalog<T extends ComponentApi>(extra: readonly T[]) {
  return basicCatalog.derive({
    catalogId: A2UI_PORTAL_CATALOG_ID,
    components: [...A2UI_BASIC_COMPONENTS, ...extra],
    functions: a2uiAllowedFunctionNames()
  });
}

let cachedCatalog: CatalogApi | undefined;

/** The catalog used to compile and validate model output. */
export function a2uiCompileCatalog(): CatalogApi {
  if (!cachedCatalog) cachedCatalog = derivePortalCatalog(portalComponentApis()) as unknown as CatalogApi;
  return cachedCatalog;
}

export function createA2uiExpressFormat(): ExpressFormat {
  return new ExpressFormat([a2uiCompileCatalog()], { version: A2UI_PROTOCOL_VERSION });
}
