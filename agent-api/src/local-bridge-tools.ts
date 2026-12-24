const str = { type: 'string' };
const num = { type: 'number' };
const bool = { type: 'boolean' };
function tool(name: string, description: string, properties: Record<string, unknown> = {}, required: string[] = []) {
  return { name: `local_${name}`, description, inputSchema: { type: 'object', properties, required, additionalProperties: false } };
}
export const localBridgeTools = [
  tool('workspace_info', 'Inspect the bound computer environment and root AGENTS.md. Call first before local work.'),
  tool('list', 'List files on the user computer.', { path: str }),
  tool('read', 'Read a local file, up to 2 MB. Text is decoded with its detected encoding (UTF-8, UTF-16, GB18030), reported as `encoding`; binary files return `binary: true` and a note instead of text. Use encoding base64 for the exact bytes. For larger files pass offset and length (bytes).', { path: str, encoding: { enum: ['utf8', 'base64'] }, offset: num, length: num }, ['path']),
  tool('write', 'Create or overwrite a local file. Parent must exist.', { path: str, content: str, encoding: { enum: ['utf8', 'base64'] } }, ['path', 'content']),
  tool('edit', 'Replace exact text in a local file, keeping its encoding and BOM. The match must be unique unless replace_all.', { path: str, old_text: str, new_text: str, replace_all: bool }, ['path', 'old_text', 'new_text']),
  tool('mkdir', 'Create a local directory.', { path: str }, ['path']),
  tool('move', 'Move or rename a local file/directory.', { path: str, destination: str }, ['path', 'destination']),
  tool('delete', 'Delete a local file/directory.', { path: str, recursive: bool }, ['path']),
  tool('exec', 'Always set `purpose`. Execute Shell on the USER COMPUTER as its OS user. Default cwd is the selected folder, not a sandbox. Use for search, git, dependencies, builds, tests, document tools. Output includes process_id/cursor; use local_process to continue. Commands time out after 120 seconds by default (max 30 minutes).', { command: str, purpose: { type: 'string', description: 'What this step does for the user, as one short phrase in the language of the conversation (for example "查询发货记录"). Shown as progress. Never include commands, paths, host names or credentials.' }, cwd: str, yield_ms: num, timeout_ms: num, env: { type: 'object', additionalProperties: str } }, ['command']),
  tool('process', 'Read incremental output, wait, send stdin, or cancel a local process from this task.', { process_id: str, cursor: num, wait_ms: num, input: str, close_stdin: bool, cancel: bool }, ['process_id']),
  tool('open', 'Open a local file or folder with the computer default application when the user wants to see it.', { path: str }, ['path']),
  tool('request_result', 'Recover a pending request by request_id, especially after connection loss. Check before retrying operations.', { request_id: str }, ['request_id'])
];
