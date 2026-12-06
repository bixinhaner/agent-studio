import type { AgentToRendererMessage } from "@a2ui/agent";
import { createA2uiExpressFormat } from "./a2ui-catalog";

export type A2uiCompileResult =
  | { ok: true; messages: AgentToRendererMessage[] }
  | { ok: false; error: string };

let parser: ReturnType<ReturnType<typeof createA2uiExpressFormat>["createParser"]> | undefined;

function sharedParser() {
  parser ??= createA2uiExpressFormat().createParser();
  return parser;
}

function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/\s*-\s*Help:.*$/s, "").trim() || "A2UI 编译失败";
}

/**
 * Compiles one A2UI Express block (the text between `<a2ui>` and `</a2ui>`)
 * into A2UI v1.0 renderer messages, validated against the pruned catalog.
 * `complete` is false while the block is still streaming; the compiler then
 * tolerates a missing tail where it can.
 */
export function compileA2uiBlock(code: string, complete: boolean): A2uiCompileResult {
  if (!code.trim()) return { ok: false, error: "A2UI 内容为空" };
  try {
    const messages = sharedParser().compile(code, complete);
    if (!messages.length) return { ok: false, error: "A2UI 没有生成任何界面" };
    return { ok: true, messages };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
}
