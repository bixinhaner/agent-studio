import { CatalogConfig, ComponentPruningTransformer, ExpressFormat, FunctionPruningTransformer } from "@a2ui/agent";
import type { CatalogApi } from "@a2ui/agent";
import { basicCatalog } from "@a2ui/web_core/catalogs/basic/v1";

/**
 * The slice of the A2UI v1.0 basic catalog that agent-studio lets the model use.
 *
 * Media components are left out: Icon needs the Material Icons font, which the
 * portal does not load, and Image/Video/AudioPlayer would load arbitrary remote
 * URLs inside a chat reply. `openUrl` is left out so a generated card can never
 * navigate the user away; Markdown links inside Text stay ordinary links.
 *
 * The same pruned catalog drives three places that must agree: the skill the
 * model reads (runtime-skills/a2ui/SKILL.md), the validator script it runs, and
 * the compiler in the browser. `scripts/build-a2ui-skill.mjs` regenerates the
 * first two and a test fails when they drift from this file.
 */
export const A2UI_ALLOWED_COMPONENTS = [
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

export const A2UI_EXCLUDED_FUNCTIONS = ["openUrl"] as const;

export const A2UI_PROTOCOL_VERSION = "1.0";

export const A2UI_BASIC_CATALOG_ID = basicCatalog.id;

let cachedCatalog: CatalogApi | undefined;

function catalogFunctionNames(catalog: CatalogApi): string[] {
  const functions = (catalog as unknown as { functions?: Map<string, unknown> | Record<string, unknown> }).functions;
  if (!functions) return [];
  return functions instanceof Map ? [...functions.keys()] : Object.keys(functions);
}

/** The pruned catalog used to compile and validate model output. */
export function a2uiCompileCatalog(): CatalogApi {
  if (cachedCatalog) return cachedCatalog;
  const allowedFunctions = catalogFunctionNames(basicCatalog as unknown as CatalogApi).filter(
    (name) => !(A2UI_EXCLUDED_FUNCTIONS as readonly string[]).includes(name)
  );
  const config = new CatalogConfig(basicCatalog as unknown as CatalogApi, [
    new ComponentPruningTransformer([...A2UI_ALLOWED_COMPONENTS]),
    new FunctionPruningTransformer(allowedFunctions)
  ]);
  cachedCatalog = config.transformedCatalog;
  return cachedCatalog;
}

export function createA2uiExpressFormat(): ExpressFormat {
  return new ExpressFormat([a2uiCompileCatalog()], { version: A2UI_PROTOCOL_VERSION });
}
