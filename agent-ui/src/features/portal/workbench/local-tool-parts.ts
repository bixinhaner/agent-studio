type Part = Record<string, any>;

export function isLocalToolPart(part: Part): boolean {
  return part.type === 'tool-call' && typeof part.toolName === 'string' && part.toolName.startsWith('local_computer.');
}

// Keep local results in the message itself so normal users can open generated files.
export function upsertLocalToolParts(content: Part[], updates: Part[]): boolean {
  let changed = false;
  for (const part of updates) {
    if (!isLocalToolPart(part)) continue;
    const index = content.findIndex(item => isLocalToolPart(item) && item.toolCallId === part.toolCallId);
    if (index >= 0) {
      if (content[index].result !== undefined && part.result === undefined) continue;
      content[index] = { ...part, started_at: content[index].started_at ?? part.started_at };
    } else content.push(part);
    changed = true;
  }
  return changed;
}

/** The local tool's JSON result, unwrapped from a string or MCP text content like the card reads it. */
export function localToolResultObject(result: unknown): Record<string, unknown> {
  let output: any = result;
  try {
    if (typeof output === 'string') output = JSON.parse(output);
    if (Array.isArray(output?.content)) {
      const item = output.content.find((c: any) => c.type === 'text');
      if (item?.text) output = JSON.parse(item.text);
    }
  } catch { return {}; }
  return output && typeof output === 'object' && !Array.isArray(output) ? output : {};
}

const MAX_PURPOSE_CHARS = 60;
/** Mirrors the server's check (local-operation-purpose.ts): the live stream carries the raw arguments. */
const UNSAFE_PURPOSE = /[\\`$|<>{}=]|(?:^|[\s"'(：:])[~.]{0,2}\/\S|\b[a-z]:\/|:\/\/|\b(?:password|passwd|secret|token|api[-_ ]?key|bearer)\b|密码|密钥|口令/i;

/** The model's short reason for a local command, or undefined when it is not safe to show. */
export function safeLocalOperationPurpose(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.replace(/\s+/g, ' ').trim();
  if (!text || UNSAFE_PURPOSE.test(text)) return undefined;
  return text.length > MAX_PURPOSE_CHARS ? `${text.slice(0, MAX_PURPOSE_CHARS - 1)}…` : text;
}

export function localToolOperation(toolName: unknown): string {
  return typeof toolName === 'string' ? toolName.split('.').pop()?.replace(/^local_/, '') || '' : '';
}

export type LocalToolFile = { toolCallId: string; path: string; deviceName?: string };

/** Files the task saved on the computer: one entry per path, latest result wins, deleted or moved ones dropped. */
export function localToolFiles(content: readonly unknown[]): LocalToolFile[] {
  const files = new Map<string, LocalToolFile>();
  for (const raw of content) {
    const part = raw as Part;
    if (!part || !isLocalToolPart(part) || part.isError) continue;
    const op = localToolOperation(part.toolName);
    if (!['write', 'edit', 'move', 'delete'].includes(op)) continue;
    const result = localToolResultObject(part.result);
    if (result.ok !== true || typeof result.path !== 'string') continue;
    files.delete(result.path);
    if (op === 'delete') continue;
    files.set(result.path, {
      toolCallId: String(part.toolCallId),
      path: result.path,
      ...(typeof result.device_name === 'string' ? { deviceName: result.device_name } : {})
    });
  }
  return [...files.values()];
}

/**
 * Whether the task is held up by the computer itself. Only the latest operation counts:
 * an earlier failure the assistant already got past needs nothing from the user.
 */
export function localToolAttention(content: readonly unknown[]): 'waiting' | 'failed' | null {
  const last = [...content].reverse().find(part => part && isLocalToolPart(part as Part)) as Part | undefined;
  if (!last || last.result === undefined) return null;
  const result = localToolResultObject(last.result);
  if (result.pending === true) return 'waiting';
  const error = typeof result.error === 'string' ? result.error : '';
  return /OFFLINE|EXPIRED|UPDATE_REQUIRED/i.test(error) ? 'failed' : null;
}
