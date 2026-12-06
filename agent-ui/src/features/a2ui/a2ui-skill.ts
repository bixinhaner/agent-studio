import { SkillGenerator } from "@a2ui/agent";
import { A2UI_ALLOWED_COMPONENTS, A2UI_EXCLUDED_FUNCTIONS, a2uiCompileCatalog, createA2uiExpressFormat } from "./a2ui-catalog";

/**
 * Builds runtime-skills/a2ui/SKILL.md: the agent-studio rules for portal cards
 * followed by the A2UI Express contract that @a2ui/agent generates for the
 * pruned catalog. Regenerate with `npm run build:a2ui-skill` (agent-ui) after
 * upgrading @a2ui/* or changing a2ui-catalog.ts; a test fails on drift.
 */
export function buildA2uiSkillMarkdown(versions: { agent: string; webCore: string }): string {
  const format = createA2uiExpressFormat();
  const generated = new SkillGenerator(format)
    .generateSkill({ name: "a2ui", description: "A2UI Express contract", catalogs: [a2uiCompileCatalog()] })
    .toMarkdown();
  const contract = generated
    .replace(/^---\n[\s\S]*?\n---\n+/, "")
    .replace(/^# A2UI Express DSL Output Contract\n+/, "")
    .replace("You must output the user interface using A2UI Express.\n\n", "")
    .trim();

  return `---
name: a2ui
description: Interactive A2UI cards inside Agent Studio portal replies (option pickers, checklists, comparisons, parameter forms, step trackers). Use only when this turn's runtime context says an A2UI renderer is available.
---

# Agent Studio A2UI cards

The Agent Studio portal renders A2UI v1.0 blocks inside your reply as native cards. A block is A2UI Express text between literal \`<a2ui>\` and \`</a2ui>\` lines, placed in your normal Markdown answer.

## When to use a card

Use A2UI only when this turn's runtime context says "A2UI renderer: available". Every other channel (DingTalk, Zendesk, CREST, API) shows the raw text, so never write \`<a2ui>\` there.

A card helps when the user has to choose, fill in or tick something, or compare a few options side by side:

- choosing between a few options or plans, with a button per option
- a checklist or troubleshooting steps the user works through
- a small form that collects the parameters you need for the next step
- a compact comparison or status summary of 2–6 items

Do not use a card for plain explanations, long tables (use a Markdown table), code, documents, or charts, maps, simulations and data explorers (those belong to the visualize skill). If you are unsure, answer in Markdown without a card.

## Rules

1. The Markdown text around the card must answer the question on its own; the card adds interaction, it does not replace the answer. Keep that text short and do not describe the card's layout.
2. At most one card per reply, written in the user's language.
3. Each block is self-contained: start with \`surface("<short-unique-id>")\`, set every data value it binds, and never update or delete a surface from an earlier reply.
4. Buttons use \`Event(name, {context}, userMessage=...)\`. When the user clicks, the portal drafts \`userMessage\` into the user's message box; the user reviews it and sends it. Write \`userMessage\` as the complete first-person request the user would send next, and bring form values into it with \`formatString\`, for example \`userMessage=formatString("请按 \${/form/site} 站点、\${/form/days} 天生成巡检计划")\`. For several lines write \`\\n\` inside the string; a backslash at the end of a line is not a line continuation.
5. Only these components exist: ${A2UI_ALLOWED_COMPONENTS.join(", ")}. ${A2UI_EXCLUDED_FUNCTIONS.join(", ")} is not available, and there are no images, icons, video or audio.
6. \`Text\` renders Markdown: write headings as \`Text("### 标题")\` and emphasis as \`**粗体**\`. Its variant may only be \`caption\` or \`body\`.
7. Give every check a message in the user's language, for example \`?required("请填写站点")\`; without one the user sees the English default. Checks only mark fields; they never block a button, so keep them for fields the next step truly needs.
8. Never put secrets, tokens, internal file paths or other users' data in a card.
9. Before answering, validate the block and fix every error it reports (do not mention this to the user):

   \`\`\`bash
   node <this skill's directory>/scripts/validate-a2ui.mjs - <<'A2UI'
   <a2ui>
   ...
   </a2ui>
   A2UI
   \`\`\`

## Example

用户问「Lite 和 Pro 套餐怎么选」时，先用文字给结论，再附一张卡片：

\`\`\`
<a2ui>
surface("plan-choice")
$/plans = [{name: "Lite", price: "¥99/月", fit: "5 人以内的小团队"}, {name: "Pro", price: "¥299/月", fit: "需要审计和 SSO 的团队"}]
root = Card(col)
col = Column([title, list, actions])
title = Text("### 套餐对比")
list = List(_template($/plans, planRow))
planRow = Row([Text(formatString("**\${name}** · \${price}")), Text($fit, "caption")], "spaceBetween")
actions = Row([pickLite, pickPro])
pickLite = Button(Text("选 Lite"), "default", Event("choose_plan", {plan: "Lite"}, userMessage="我选 Lite 套餐，请告诉我开通步骤"))
pickPro = Button(Text("选 Pro"), "primary", Event("choose_plan", {plan: "Pro"}, userMessage="我选 Pro 套餐，请告诉我开通步骤"))
</a2ui>
\`\`\`

## A2UI Express contract

Generated from @a2ui/agent ${versions.agent} and @a2ui/web_core ${versions.webCore} for the A2UI v1.0 basic catalog, limited to the components above.

${contract}
`;
}
