import fs from "node:fs";
import path from "node:path";
import type { A2uiOfficialExample } from "../../src/features/a2ui/a2ui-gallery";

/** The example cards shipped with @a2ui/web_core's v1.0 basic catalog, sorted by file name. */
export function readOfficialA2uiExamples(uiRoot: string): A2uiOfficialExample[] {
  const dir = path.join(uiRoot, "node_modules", "@a2ui", "web_core", "src", "v1_0", "schemas", "catalogs", "basic", "examples");
  return fs
    .readdirSync(dir)
    .filter((file) => file.endsWith(".json"))
    .sort()
    .map((file) => ({ file, ...JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")) }));
}
