/** A turn the user stopped on purpose. It still costs tokens but is not a service failure. */
export const USAGE_RESULT_CANCELLED = "cancelled";

/** An external system closed its connection (usually its own timeout) before the answer was ready. */
export const USAGE_RESULT_CLIENT_DISCONNECTED = "client_disconnected";

export type UsageTurnResultStatus =
  | "success"
  | "failed"
  | typeof USAGE_RESULT_CANCELLED
  | typeof USAGE_RESULT_CLIENT_DISCONNECTED;

function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { name, category } = error as { name?: unknown; category?: unknown };
  return name === "AbortError" || category === "client_aborted";
}

/**
 * Result status for a turn that ended in an error. When the user's explicit stop request fired
 * (not a deploy drain or system interrupt) the turn is `cancelled`. When an external caller's
 * connection closed and that abort is what ended the turn, it is `client_disconnected`; a real
 * error stays `failed` even if the caller also went away.
 */
export function usageResultStatusForTurn(
  resultStatus: "success" | "failed",
  userCancelSignal: AbortSignal | undefined,
  caller: { disconnectSignal?: AbortSignal; error?: unknown } = {}
): UsageTurnResultStatus {
  if (resultStatus !== "failed") return resultStatus;
  if (userCancelSignal?.aborted) return USAGE_RESULT_CANCELLED;
  if (caller.disconnectSignal?.aborted && isAbortError(caller.error)) return USAGE_RESULT_CLIENT_DISCONNECTED;
  return resultStatus;
}

/** Failure counters exclude user stops and caller disconnects; success counters still only count `success`. */
export function isUsageFailure(resultStatus: string | null | undefined): boolean {
  return (
    resultStatus !== "success" &&
    resultStatus !== USAGE_RESULT_CANCELLED &&
    resultStatus !== USAGE_RESULT_CLIENT_DISCONNECTED
  );
}
