import { asRecord } from "./portal-value-utils";
import { coerceDate } from "./portal-formatting";

/** Saved by the server (chat-stopped-message.ts) when a response is stopped before any answer text. */
export const STOPPED_PLACEHOLDER_TEXT = "Response stopped.";

export type AnswerOutcome = "running" | "stopped" | "failed" | "done";

export function answerOutcome(message: unknown): AnswerOutcome {
  const item = asRecord(message);
  const status = asRecord(item?.status);
  if (status?.type === "running") return "running";
  const custom = asRecord(asRecord(item?.metadata)?.custom);
  if (custom?.stopped === true || (status?.type === "incomplete" && status.reason === "cancelled")) return "stopped";
  if (custom?.failed === true || (status?.type === "incomplete" && status.reason === "error")) return "failed";
  return "done";
}

export function isStoppedPlaceholder(text: unknown): boolean {
  return typeof text === "string" && text.trim() === STOPPED_PLACEHOLDER_TEXT;
}

/** Whether a stopped answer still holds some of the answer itself. */
export function hasPartialAnswer(content: readonly unknown[]): boolean {
  return content.some((part) => {
    const item = asRecord(part);
    return item?.type === "text" && typeof item.text === "string" && Boolean(item.text.trim()) && !isStoppedPlaceholder(item.text);
  });
}

/** When the question right before a message was asked. */
export function questionAskedAt(messages: readonly unknown[], messageId: string): number | undefined {
  const index = messages.findIndex((message) => asRecord(message)?.id === messageId);
  const previous = index > 0 ? asRecord(messages[index - 1]) : null;
  return previous?.role === "user" ? coerceDate(previous.createdAt)?.getTime() : undefined;
}

/**
 * Question to finished answer. A saved answer is stamped when it finished, one streamed on
 * this page when it started, so the latest known time counts. Falls back to the steps alone.
 */
export function answerDurationMs(input: {
  askedAt?: number;
  finishedAt: Array<number | undefined>;
  stepsMs?: number;
}): number | undefined {
  const ends = input.finishedAt.filter((value): value is number => value !== undefined);
  const total = input.askedAt !== undefined && ends.length ? Math.max(...ends) - input.askedAt : 0;
  const longest = Math.max(total, input.stepsMs ?? 0);
  return longest > 0 ? longest : undefined;
}
