const MAX_PURPOSE_CHARS = 60;
/** Paths, URLs, shell syntax and secret-like words: the portal must never show them. */
const UNSAFE_PURPOSE = /[\\`$|<>{}=]|(?:^|[\s"'(：:])[~.]{0,2}\/\S|\b[a-z]:\/|:\/\/|\b(?:password|passwd|secret|token|api[-_ ]?key|bearer)\b|密码|密钥|口令/i;

/** The model's short reason for a local command, or undefined when it is not safe to show to the user. */
export function safeLocalOperationPurpose(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.replace(/\s+/g, " ").trim();
  if (!text || UNSAFE_PURPOSE.test(text)) return undefined;
  return text.length > MAX_PURPOSE_CHARS ? `${text.slice(0, MAX_PURPOSE_CHARS - 1)}…` : text;
}
