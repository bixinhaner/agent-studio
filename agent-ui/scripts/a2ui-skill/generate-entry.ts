import fs from "node:fs";
import path from "node:path";
import { buildA2uiGalleryMarkdown } from "../../src/features/a2ui/a2ui-gallery";
import { buildA2uiCompactReference, buildA2uiContractMarkdown, buildA2uiPatternsMarkdown, buildA2uiSkillMarkdown, buildA2uiTechniquesMarkdown } from "../../src/features/a2ui/a2ui-skill";
import { readOfficialA2uiExamples } from "./official-examples";

const [outputPath, agentVersion, webCoreVersion, uiRoot] = process.argv.slice(2);
fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, buildA2uiSkillMarkdown({ agent: agentVersion, webCore: webCoreVersion }), "utf8");
const galleryPath = path.join(path.dirname(outputPath), "references", "a2ui-gallery.md");
fs.mkdirSync(path.dirname(galleryPath), { recursive: true });
fs.writeFileSync(galleryPath, buildA2uiGalleryMarkdown(readOfficialA2uiExamples(uiRoot), webCoreVersion), "utf8");
fs.writeFileSync(path.join(path.dirname(galleryPath), "a2ui-patterns.md"), buildA2uiPatternsMarkdown(), "utf8");
fs.writeFileSync(path.join(path.dirname(galleryPath), "a2ui-contract.md"), buildA2uiContractMarkdown({ agent: agentVersion, webCore: webCoreVersion }), "utf8");
fs.writeFileSync(path.join(path.dirname(galleryPath), "a2ui-techniques.md"), buildA2uiTechniquesMarkdown(), "utf8");
fs.writeFileSync(path.join(path.dirname(galleryPath), "a2ui-compact.md"), buildA2uiCompactReference(), "utf8");
