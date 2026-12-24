import { describe, expect, it } from "vitest";

import { isUsageFailure, usageResultStatusForTurn } from "./usage-result-status.js";

describe("usageResultStatusForTurn", () => {
  it("marks a failed turn as cancelled only after the user's explicit stop", () => {
    const userStop = new AbortController();
    expect(usageResultStatusForTurn("failed", userStop.signal)).toBe("failed");
    expect(usageResultStatusForTurn("failed", undefined)).toBe("failed");
    userStop.abort();
    expect(usageResultStatusForTurn("failed", userStop.signal)).toBe("cancelled");
    expect(usageResultStatusForTurn("success", userStop.signal)).toBe("success");
  });
});

describe("usageResultStatusForTurn for external callers", () => {
  const aborted = Object.assign(new Error("Codex app-server turn aborted by client"), { category: "client_aborted" });
  const iteratorAborted = Object.assign(new Error("Codex runtime request aborted"), { name: "AbortError" });

  it("marks a turn ended by the caller's disconnect", () => {
    const connection = new AbortController();
    const caller = { disconnectSignal: connection.signal, error: aborted };
    expect(usageResultStatusForTurn("failed", undefined, caller)).toBe("failed");
    connection.abort();
    expect(usageResultStatusForTurn("failed", undefined, caller)).toBe("client_disconnected");
    expect(usageResultStatusForTurn("failed", undefined, { ...caller, error: iteratorAborted })).toBe("client_disconnected");
    expect(usageResultStatusForTurn("success", undefined, caller)).toBe("success");
  });

  it("keeps real errors and internal aborts as failures, and explicit stops as cancelled", () => {
    const connection = new AbortController();
    connection.abort();
    const caller = { disconnectSignal: connection.signal, error: aborted };
    expect(usageResultStatusForTurn("failed", undefined, { ...caller, error: new Error("model overloaded") })).toBe("failed");
    expect(usageResultStatusForTurn("failed", undefined, { error: aborted })).toBe("failed");
    expect(usageResultStatusForTurn("failed", connection.signal, caller)).toBe("cancelled");
  });
});

describe("isUsageFailure", () => {
  it("excludes successes and user cancellations", () => {
    expect(isUsageFailure("success")).toBe(false);
    expect(isUsageFailure("cancelled")).toBe(false);
    expect(isUsageFailure("client_disconnected")).toBe(false);
    expect(isUsageFailure("failed")).toBe(true);
    expect(isUsageFailure("denied")).toBe(true);
  });
});
