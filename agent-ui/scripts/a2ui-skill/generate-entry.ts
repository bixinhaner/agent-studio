import fs from "node:fs";
import path from "node:path";
import { buildA2uiSkillMarkdown } from "../../src/features/a2ui/a2ui-skill";

const [outputPath, agentVersion, webCoreVersion] = process.argv.slice(2);
fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, buildA2uiSkillMarkdown({ agent: agentVersion, webCore: webCoreVersion }), "utf8");
