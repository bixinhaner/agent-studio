import { describe, expect, it } from "vitest";
import { answerDurationMs, answerOutcome, hasPartialAnswer, questionAskedAt } from "./answer-outcome";

describe("answer outcome", () => {
  it("tells stopped, failed, running and finished answers apart", () => {
    expect(answerOutcome({ status: { type: "running" } })).toBe("running");
    expect(answerOutcome({ status: { type: "incomplete", reason: "cancelled" } })).toBe("stopped");
    expect(answerOutcome({ status: { type: "complete" }, metadata: { custom: { stopped: true } } })).toBe("stopped");
    expect(answerOutcome({ status: { type: "incomplete", reason: "error" } })).toBe("failed");
    expect(answerOutcome({ status: { type: "complete", reason: "stop" } })).toBe("done");
  });

  it("does not count the server placeholder as an answer", () => {
    expect(hasPartialAnswer([{ type: "text", text: "Response stopped." }])).toBe(false);
    expect(hasPartialAnswer([{ type: "text", text: "写到一半" }])).toBe(true);
  });

  it("measures from the question to the latest known end, never less than the steps", () => {
    const askedAt = 1_000;
    expect(answerDurationMs({ askedAt, finishedAt: [undefined, 91_000, 60_000], stepsMs: 20_000 })).toBe(90_000);
    // Streamed on this page: the message is stamped when it started.
    expect(answerDurationMs({ askedAt, finishedAt: [91_000, 1_100], stepsMs: 20_000 })).toBe(90_000);
    expect(answerDurationMs({ finishedAt: [91_000], stepsMs: 20_000 })).toBe(20_000);
    expect(answerDurationMs({ askedAt: 5_000, finishedAt: [4_000] })).toBeUndefined();
  });

  it("uses only the question directly before the answer", () => {
    const messages = [{ id: "u", role: "user", createdAt: new Date(1_000) }, { id: "a", role: "assistant" }, { id: "b", role: "assistant" }];
    expect(questionAskedAt(messages, "a")).toBe(1_000);
    expect(questionAskedAt(messages, "b")).toBeUndefined();
  });
});
