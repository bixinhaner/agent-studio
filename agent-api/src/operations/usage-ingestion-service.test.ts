import { describe, expect, it } from "vitest";

import { calculateEstimatedCost, UsageIngestionService } from "./usage-ingestion-service.js";
import type { CostProfileRecord } from "../persistence/cost-profile-repository.js";
import type { CreateUsageEventInput } from "../persistence/usage-event-repository.js";
import { noModelUsageSnapshot } from "../live-runtime-session.js";
import { UsageRecorder } from "./usage-recorder.js";

const profile: CostProfileRecord = {
  id: "profile-gpt-54",
  model: "gpt-5.4",
  inputTokenPrice: "2.500000",
  cachedInputTokenPrice: "0.250000",
  cacheWriteTokenPrice: "0.000000",
  outputTokenPrice: "15.000000",
  internalCostMultiplier: "1.2000",
  isActive: true,
  createdAt: "2026-04-15T00:00:00.000Z",
  updatedAt: "2026-04-15T00:00:00.000Z"
};

describe("UsageIngestionService", () => {
  it.each(["gpt-6.2-astra", "gpt-6.3-astra"])("prices %s cached reads and long context at the 272K boundary", (model) => {
    const astra62: CostProfileRecord = { ...profile, model,
      inputTokenPrice: "8", cachedInputTokenPrice: "0.4", cacheWriteTokenPrice: "10", outputTokenPrice: "40",
      internalCostMultiplier: "0.1", longContextThresholdTokens: 272000,
      longContextInputMultiplier: "2", longContextOutputMultiplier: "1.5" };
    const cost = (inputTokens: number) => calculateEstimatedCost({ profile: astra62, inputTokens,
      cachedInputTokens: 20000, cacheWriteTokens: 10000, outputTokens: 10000, cacheWriteTelemetryAvailable: true });
    expect(cost(100000)).toMatchObject({ estimatedCost: "1.068000", internalCost: "0.106800", longContextApplied: false });
    expect(cost(272000)).toMatchObject({ estimatedCost: "2.444000", longContextApplied: false });
    expect(cost(272001)).toMatchObject({ estimatedCost: "4.688016", longContextApplied: true });
  });

  it("prices GPT-6.1 Sol cached reads separately and preserves the 272K boundary", () => {
    const sol61: CostProfileRecord = { ...profile, model: "gpt-6.1-sol",
      inputTokenPrice: "2", cachedInputTokenPrice: "0.1", cacheWriteTokenPrice: "2.5", outputTokenPrice: "10",
      internalCostMultiplier: "0.1", longContextThresholdTokens: 272000,
      longContextInputMultiplier: "2", longContextOutputMultiplier: "1.5" };
    const cost = (inputTokens: number) => calculateEstimatedCost({ profile: sol61, inputTokens,
      cachedInputTokens: 20000, cacheWriteTokens: 10000, outputTokens: 10000, cacheWriteTelemetryAvailable: true });
    expect(cost(100000)).toMatchObject({ estimatedCost: "0.267000", internalCost: "0.026700", longContextApplied: false });
    expect(cost(272000)).toMatchObject({ estimatedCost: "0.611000", longContextApplied: false });
    expect(cost(272001)).toMatchObject({ estimatedCost: "1.172004", longContextApplied: true });
  });

  it("charges Codex signed in with ChatGPT the standard rate past 272K; only API billing pays the surcharge", async () => {
    const sol62: CostProfileRecord = { ...profile, model: "gpt-6.2-sol",
      inputTokenPrice: "2", cachedInputTokenPrice: "0.1", cacheWriteTokenPrice: "2.5", outputTokenPrice: "10",
      internalCostMultiplier: "0.1", longContextThresholdTokens: 272000,
      longContextInputMultiplier: "2", longContextOutputMultiplier: "1.5" };
    const cost = (billing?: "chatgpt" | "api") => calculateEstimatedCost({ profile: sol62, inputTokens: 272001,
      cachedInputTokens: 20000, cacheWriteTokens: 10000, outputTokens: 10000, cacheWriteTelemetryAvailable: true, billing });
    expect(cost("chatgpt")).toMatchObject({ estimatedCost: "0.611002", longContextApplied: false, longContextInvocationCount: 0,
      maxInvocationInputTokens: 272001 });
    expect(cost("api")).toMatchObject({ estimatedCost: "1.172004", longContextApplied: true });
    expect(cost(undefined)).toMatchObject({ estimatedCost: "1.172004", longContextApplied: true });

    let stored: any;
    const service = new UsageIngestionService({
      costProfiles: { async getActiveByModel() { return sol62; } },
      usageEvents: {
        async list() { return []; },
        async create() { throw new Error("must use turn key"); },
        async createCodexTurn(input) { stored = input; return { ...input, createdAt: "2026-11-20T10:00:00Z" } as any; }
      }
    });
    await service.recordCodexRuntimeUsage({ model: "gpt-6.2-sol", featureType: "chat", billing: "chatgpt",
      codexThreadId: "thread", codexTurnId: "turn", codexRuntimeUsageKind: "turn_delta", accountingSource: "response_id",
      inputTokens: 300000, cachedInputTokens: 290000, cacheWriteTokens: 0, outputTokens: 1000,
      codexRuntimeModelInvocations: [{ inputTokens: 300000, cachedInputTokens: 290000, cacheWriteTokens: 0, outputTokens: 1000 }]
    });
    // 10K uncached * 2 + 290K cached * 0.1 + 1K output * 10 per 1M tokens, no long-context multiplier.
    expect(stored.estimatedCost).toBe("0.059000");
    expect(stored.metadata._costProfile).toMatchObject({ billing: "chatgpt", longContextApplied: false,
      maxInvocationInputTokens: 300000 });
  });

  it("persists canonical call receipts with a durable turn key instead of the high-water path", async () => {
    let stored: any;
    const service = new UsageIngestionService({
      costProfiles: { async getActiveByModel() { return profile; } },
      usageEvents: {
        async list() { return []; },
        async create() { throw new Error("must use turn key"); },
        async createCodexCumulative() { throw new Error("must not subtract high-water"); },
        async createCodexTurn(input) { stored = input; return { ...input, createdAt: "2026-09-20T10:00:00Z" } as any; }
      }
    });
    await service.recordCodexRuntimeUsage({ model: "gpt-5.4", featureType: "chat", codexThreadId: "thread", codexTurnId: "turn",
      codexRuntimeUsageKind: "turn_delta", accountingSource: "response_id", inputTokens: 120, cachedInputTokens: 60, cacheWriteTokens: 0, outputTokens: 4,
      codexRuntimeCumulativeUsage: { inputTokens: 20, cachedInputTokens: 10, outputTokens: 2 },
      codexRuntimeModelInvocations: [{ inputTokens: 120, cachedInputTokens: 60, cacheWriteTokens: 0, outputTokens: 4 }]
    });
    expect(stored.id).toMatch(/^codex-turn-/);
    expect(stored.inputTokens).toBe(120);
    expect(stored.metadata._usageAccounting).toMatchObject({ status: "complete", source: "response_id", turnId: "turn" });
    expect(stored.metadata._usageAccounting.invocations).toHaveLength(1);
  });

  it("prices Astra cache writes and crosses the long-context boundary only above 272K", () => {
    const astra: CostProfileRecord = {...profile, model: "gpt-6-astra",
      inputTokenPrice: "10", cachedInputTokenPrice: "1", cacheWriteTokenPrice: "12.5", outputTokenPrice: "50",
      longContextThresholdTokens: 272000, longContextInputMultiplier: "2", longContextOutputMultiplier: "1.5"};
    const cost = (inputTokens: number) => calculateEstimatedCost({profile: astra, inputTokens,
      cachedInputTokens: 20000, cacheWriteTokens: 10000, outputTokens: 10000, cacheWriteTelemetryAvailable: true});
    expect(cost(100000)).toMatchObject({estimatedCost: "1.345000", internalCost: "1.614000", longContextApplied: false});
    expect(cost(272000)).toMatchObject({estimatedCost: "3.065000", longContextApplied: false});
    expect(cost(272001)).toMatchObject({estimatedCost: "5.880020", longContextApplied: true});
    expect(calculateEstimatedCost({profile: astra, inputTokens: 10, cachedInputTokens: 50,
      cacheWriteTokens: 50, outputTokens: 0, cacheWriteTelemetryAvailable: true}).estimatedCost).toBe("0.000010");
  });

  it("calculates costs from prices configured per 1M tokens", async () => {
    let createdInput: (CreateUsageEventInput & { estimatedCost: string; internalCost: string }) | undefined;
    const service = new UsageIngestionService({
      costProfiles: {
        async getActiveByModel() {
          return profile;
        }
      },
      usageEvents: {
        async list() {
          return [];
        },
        async create(input) {
          createdInput = input as CreateUsageEventInput & { estimatedCost: string; internalCost: string };
          return {
            id: "usage-1",
            organizationId: input.organizationId,
            userId: input.userId,
            departmentIdSnapshot: input.departmentIdSnapshot,
            threadId: input.threadId,
            sessionId: input.sessionId,
            model: input.model,
            featureType: input.featureType,
            inputTokens: input.inputTokens ?? 0,
            cachedInputTokens: input.cachedInputTokens ?? 0,
            outputTokens: input.outputTokens ?? 0,
            estimatedCost: input.estimatedCost ?? "0.000000",
            internalCost: input.internalCost ?? "0.000000",
            resultStatus: input.resultStatus,
            metadata: input.metadata,
            createdAt: "2026-04-15T00:00:00.000Z"
          };
        }
      }
    });

    await service.record({
      organizationId: "org-1",
      model: "gpt-5.4",
      featureType: "chat",
      inputTokens: 1_000_000,
      cachedInputTokens: 1_000_000,
      outputTokens: 1_000_000
    });

    expect(createdInput?.estimatedCost).toBe("15.250000");
    expect(createdInput?.internalCost).toBe("18.300000");
    expect(createdInput?.metadata).toMatchObject({
      _costProfile: {
        matched: true,
        profileId: "profile-gpt-54",
        model: "gpt-5.4",
        inputTokenPrice: "2.500000",
        cachedInputTokenPrice: "0.250000",
        outputTokenPrice: "15.000000",
        internalCostMultiplier: "1.2000"
      }
    });
  });

  it("prices GPT-5.6 cache writes separately when runtime telemetry provides them", async () => {
    const gpt56Profile: CostProfileRecord = {
      ...profile,
      id: "profile-gpt-56-terra",
      model: "gpt-5.6-terra",
      cacheWriteTokenPrice: "3.125000"
    };
    let createdInput: (CreateUsageEventInput & { estimatedCost: string; internalCost: string }) | undefined;
    const service = new UsageIngestionService({
      costProfiles: { async getActiveByModel() { return gpt56Profile; } },
      usageEvents: {
        async list() { return []; },
        async create(input) {
          createdInput = input as CreateUsageEventInput & { estimatedCost: string; internalCost: string };
          return {
            id: "usage-cache-write",
            model: input.model,
            featureType: input.featureType,
            inputTokens: input.inputTokens ?? 0,
            cachedInputTokens: input.cachedInputTokens ?? 0,
            cacheWriteTokens: input.cacheWriteTokens ?? 0,
            outputTokens: input.outputTokens ?? 0,
            estimatedCost: input.estimatedCost ?? "0.000000",
            internalCost: input.internalCost ?? "0.000000",
            resultStatus: input.resultStatus,
            metadata: input.metadata,
            createdAt: "2026-07-10T00:00:00.000Z"
          };
        }
      }
    });

    await service.record({
      model: "gpt-5.6-terra",
      featureType: "chat",
      inputTokens: 1_000_000,
      cachedInputTokens: 200_000,
      cacheWriteTokens: 100_000,
      outputTokens: 100_000
    });

    expect(createdInput?.estimatedCost).toBe("3.612500");
    expect(createdInput?.cacheWriteTokens).toBe(100_000);
    expect(createdInput?.metadata).toMatchObject({
      _costProfile: { costCompleteness: "complete" }
    });
  });

  it("uses the cache-write upper bound when app-server omits cache-write telemetry", async () => {
    const gpt56Profile: CostProfileRecord = {
      ...profile,
      id: "profile-gpt-56-sol",
      model: "gpt-5.6-sol",
      cacheWriteTokenPrice: "6.250000"
    };
    let createdInput: (CreateUsageEventInput & { estimatedCost: string; internalCost: string }) | undefined;
    const service = new UsageIngestionService({
      costProfiles: { async getActiveByModel() { return gpt56Profile; } },
      usageEvents: {
        async list() { return []; },
        async create(input) {
          createdInput = input as CreateUsageEventInput & { estimatedCost: string; internalCost: string };
          return {
            id: "usage-partial",
            model: input.model,
            featureType: input.featureType,
            inputTokens: input.inputTokens ?? 0,
            cachedInputTokens: input.cachedInputTokens ?? 0,
            outputTokens: input.outputTokens ?? 0,
            estimatedCost: input.estimatedCost ?? "0.000000",
            internalCost: input.internalCost ?? "0.000000",
            resultStatus: input.resultStatus,
            metadata: input.metadata,
            createdAt: "2026-07-10T00:00:00.000Z"
          };
        }
      }
    });

    await service.record({
      model: "gpt-5.6-sol",
      featureType: "chat",
      inputTokens: 1000,
      cachedInputTokens: 200,
      outputTokens: 100
    });

    expect(createdInput?.estimatedCost).toBe("0.006550");
    expect(createdInput?.cacheWriteTokens).toBe(0);
    expect(createdInput?.metadata).toMatchObject({
      _costProfile: { costCompleteness: "upper_bound_missing_cache_write_tokens" }
    });
  });

  it("applies configured long-context multipliers in the shared pricing path", async () => {
    const longContextProfile = {
      ...profile,
      id: "profile-gpt-56-terra-long-context",
      model: "gpt-5.6-terra",
      longContextThresholdTokens: 272_000,
      longContextInputMultiplier: "2.0000",
      longContextOutputMultiplier: "1.5000"
    } as CostProfileRecord;
    let createdInput: (CreateUsageEventInput & { estimatedCost: string; metadata?: unknown }) | undefined;
    const service = new UsageIngestionService({
      costProfiles: { async getActiveByModel() { return longContextProfile; } },
      usageEvents: {
        async list() { return []; },
        async create(input) {
          createdInput = input as CreateUsageEventInput & { estimatedCost: string; metadata?: unknown };
          return {
            id: "usage-long-context",
            model: input.model,
            featureType: input.featureType,
            inputTokens: input.inputTokens ?? 0,
            cachedInputTokens: input.cachedInputTokens ?? 0,
            outputTokens: input.outputTokens ?? 0,
            estimatedCost: input.estimatedCost ?? "0.000000",
            internalCost: input.internalCost ?? "0.000000",
            resultStatus: input.resultStatus,
            metadata: input.metadata,
            createdAt: "2026-07-10T00:00:00.000Z"
          };
        }
      }
    });

    await service.record({
      model: "gpt-5.6-terra",
      featureType: "chat",
      inputTokens: 300_000,
      outputTokens: 100_000
    });

    expect(createdInput?.estimatedCost).toBe("3.750000");
    expect(createdInput?.metadata).toMatchObject({
      _costProfile: {
        longContextApplied: true,
        longContextPricingBasis: "aggregate_request"
      }
    });
  });

  it("does not apply long-context multipliers when a Codex turn exceeds 272k only in aggregate", async () => {
    const longContextProfile = {
      ...profile,
      id: "profile-gpt-56-sol-invocations",
      model: "gpt-5.6-sol",
      longContextThresholdTokens: 272_000,
      longContextInputMultiplier: "2.0000",
      longContextOutputMultiplier: "1.5000"
    } as CostProfileRecord;
    let createdInput: (CreateUsageEventInput & { estimatedCost: string; metadata?: unknown }) | undefined;
    const service = new UsageIngestionService({
      costProfiles: { async getActiveByModel() { return longContextProfile; } },
      usageEvents: {
        async list() { return []; },
        async create(input) {
          createdInput = input as CreateUsageEventInput & { estimatedCost: string; metadata?: unknown };
          return {
            id: "usage-codex-aggregate",
            model: input.model,
            featureType: input.featureType,
            inputTokens: input.inputTokens ?? 0,
            cachedInputTokens: input.cachedInputTokens ?? 0,
            outputTokens: input.outputTokens ?? 0,
            estimatedCost: input.estimatedCost ?? "0.000000",
            internalCost: input.internalCost ?? "0.000000",
            resultStatus: input.resultStatus,
            metadata: input.metadata,
            createdAt: "2026-07-13T00:00:00.000Z"
          };
        }
      }
    });

    await service.recordCodexRuntimeUsage({
      sessionId: "session-codex-aggregate",
      model: "gpt-5.6-sol",
      featureType: "chat",
      inputTokens: 450_000,
      outputTokens: 2500,
      codexRuntimeModelInvocations: [
        { inputTokens: 200_000, cachedInputTokens: 0, outputTokens: 1000 },
        { inputTokens: 250_000, cachedInputTokens: 0, outputTokens: 1500 }
      ]
    });

    expect(createdInput?.estimatedCost).toBe("1.162500");
    expect(createdInput?.metadata).toMatchObject({
      _costProfile: {
        longContextApplied: false,
        longContextInvocationCount: 0,
        maxInvocationInputTokens: 250_000,
        longContextPricingBasis: "model_invocation",
        longContextPricingComplete: true
      }
    });
  });

  it("applies long-context multipliers only to the Codex model invocation over 272k", async () => {
    const longContextProfile = {
      ...profile,
      id: "profile-gpt-56-sol-mixed-invocations",
      model: "gpt-5.6-sol",
      longContextThresholdTokens: 272_000,
      longContextInputMultiplier: "2.0000",
      longContextOutputMultiplier: "1.5000"
    } as CostProfileRecord;
    let createdInput: (CreateUsageEventInput & { estimatedCost: string; metadata?: unknown }) | undefined;
    const service = new UsageIngestionService({
      costProfiles: { async getActiveByModel() { return longContextProfile; } },
      usageEvents: {
        async list() { return []; },
        async create(input) {
          createdInput = input as CreateUsageEventInput & { estimatedCost: string; metadata?: unknown };
          return {
            id: "usage-codex-mixed",
            model: input.model,
            featureType: input.featureType,
            inputTokens: input.inputTokens ?? 0,
            cachedInputTokens: input.cachedInputTokens ?? 0,
            outputTokens: input.outputTokens ?? 0,
            estimatedCost: input.estimatedCost ?? "0.000000",
            internalCost: input.internalCost ?? "0.000000",
            resultStatus: input.resultStatus,
            metadata: input.metadata,
            createdAt: "2026-07-13T00:00:00.000Z"
          };
        }
      }
    });

    await service.recordCodexRuntimeUsage({
      sessionId: "session-codex-mixed",
      model: "gpt-5.6-sol",
      featureType: "chat",
      inputTokens: 400_000,
      outputTokens: 150_000,
      codexRuntimeModelInvocations: [
        { inputTokens: 300_000, cachedInputTokens: 0, outputTokens: 100_000 },
        { inputTokens: 100_000, cachedInputTokens: 0, outputTokens: 50_000 }
      ]
    });

    expect(createdInput?.estimatedCost).toBe("4.750000");
    expect(createdInput?.metadata).toMatchObject({
      _costProfile: {
        longContextApplied: true,
        longContextInvocationCount: 1,
        maxInvocationInputTokens: 300_000,
        longContextPricingBasis: "model_invocation",
        longContextPricingComplete: true
      }
    });
  });

  it("bounds cached input tokens before storing and billing", async () => {
    let createdInput: (CreateUsageEventInput & { estimatedCost: string; internalCost: string }) | undefined;
    const service = new UsageIngestionService({
      costProfiles: {
        async getActiveByModel() {
          return profile;
        }
      },
      usageEvents: {
        async list() {
          return [];
        },
        async create(input) {
          createdInput = input as CreateUsageEventInput & { estimatedCost: string; internalCost: string };
          return {
            id: "usage-1",
            organizationId: input.organizationId,
            userId: input.userId,
            departmentIdSnapshot: input.departmentIdSnapshot,
            threadId: input.threadId,
            sessionId: input.sessionId,
            model: input.model,
            featureType: input.featureType,
            inputTokens: input.inputTokens ?? 0,
            cachedInputTokens: input.cachedInputTokens ?? 0,
            outputTokens: input.outputTokens ?? 0,
            estimatedCost: input.estimatedCost ?? "0.000000",
            internalCost: input.internalCost ?? "0.000000",
            resultStatus: input.resultStatus,
            metadata: input.metadata,
            createdAt: "2026-04-15T00:00:00.000Z"
          };
        }
      }
    });

    await service.record({
      organizationId: "org-1",
      model: "gpt-5.4",
      featureType: "chat",
      inputTokens: 1000,
      cachedInputTokens: 2000,
      outputTokens: 100
    });

    expect(createdInput?.inputTokens).toBe(1000);
    expect(createdInput?.cachedInputTokens).toBe(1000);
    expect(createdInput?.outputTokens).toBe(100);
    expect(createdInput?.estimatedCost).toBe("0.001750");
  });

  it("records Codex runtime cumulative snapshots as per-turn deltas", async () => {
    const createdInputs: Array<CreateUsageEventInput & { estimatedCost: string; internalCost: string }> = [];
    const service = new UsageIngestionService({
      costProfiles: {
        async getActiveByModel() {
          return profile;
        }
      },
      usageEvents: {
        async list() {
          return createdInputs
            .map((input, index) => ({
              id: `usage-${index + 1}`,
              organizationId: input.organizationId,
              userId: input.userId,
              departmentIdSnapshot: input.departmentIdSnapshot,
              threadId: input.threadId,
              sessionId: input.sessionId,
              model: input.model,
              featureType: input.featureType,
              inputTokens: input.inputTokens ?? 0,
              cachedInputTokens: input.cachedInputTokens ?? 0,
              outputTokens: input.outputTokens ?? 0,
              estimatedCost: input.estimatedCost,
              internalCost: input.internalCost,
              resultStatus: input.resultStatus,
              metadata: input.metadata,
              createdAt: `2026-04-15T00:00:0${index}.000Z`
            }))
            .reverse();
        },
        async create(input) {
          const createdInput = input as CreateUsageEventInput & { estimatedCost: string; internalCost: string };
          createdInputs.push(createdInput);
          return {
            id: `usage-${createdInputs.length}`,
            organizationId: input.organizationId,
            userId: input.userId,
            departmentIdSnapshot: input.departmentIdSnapshot,
            threadId: input.threadId,
            sessionId: input.sessionId,
            model: input.model,
            featureType: input.featureType,
            inputTokens: input.inputTokens ?? 0,
            cachedInputTokens: input.cachedInputTokens ?? 0,
            outputTokens: input.outputTokens ?? 0,
            estimatedCost: input.estimatedCost ?? "0.000000",
            internalCost: input.internalCost ?? "0.000000",
            resultStatus: input.resultStatus,
            metadata: input.metadata,
            createdAt: "2026-04-15T00:00:00.000Z"
          };
        }
      }
    });

    await service.recordCodexRuntimeUsage({
      sessionId: "session-1",
      model: "gpt-5.4",
      featureType: "chat",
      inputTokens: 1000,
      cachedInputTokens: 300,
      outputTokens: 100,
      metadata: { source: "chat_stream" }
    });
    await service.recordCodexRuntimeUsage({
      sessionId: "session-1",
      model: "gpt-5.4",
      featureType: "chat",
      inputTokens: 1800,
      cachedInputTokens: 900,
      outputTokens: 250,
      metadata: { source: "chat_stream" }
    });

    expect(createdInputs).toHaveLength(2);
    expect(createdInputs[0]).toMatchObject({
      inputTokens: 1000,
      cachedInputTokens: 300,
      outputTokens: 100
    });
    expect(createdInputs[1]).toMatchObject({
      inputTokens: 800,
      cachedInputTokens: 600,
      outputTokens: 150
    });
    expect(createdInputs[1].metadata).toMatchObject({
      source: "chat_stream",
      _codexRuntimeUsage: {
        version: 1,
        kind: "cumulative_snapshot",
        inputTokens: 1800,
        cachedInputTokens: 900,
        outputTokens: 250
      }
    });
  });

  it("uses the current snapshot when a Codex runtime counter resets", async () => {
    const service = new UsageIngestionService({
      costProfiles: {
        async getActiveByModel() {
          return profile;
        }
      },
      usageEvents: {
        async list() {
          return [{
            id: "usage-previous",
            sessionId: "session-1",
            model: "gpt-5.4",
            featureType: "chat",
            inputTokens: 9000,
            cachedInputTokens: 8000,
            outputTokens: 700,
            estimatedCost: "0.000000",
            internalCost: "0.000000",
            resultStatus: "success",
            metadata: {
              _codexRuntimeUsage: {
                version: 1,
                kind: "cumulative_snapshot",
                inputTokens: 9000,
                cachedInputTokens: 8000,
                outputTokens: 700
              }
            },
            createdAt: "2026-04-15T00:00:00.000Z"
          }];
        },
        async create(input) {
          return {
            id: "usage-next",
            organizationId: input.organizationId,
            userId: input.userId,
            departmentIdSnapshot: input.departmentIdSnapshot,
            threadId: input.threadId,
            sessionId: input.sessionId,
            model: input.model,
            featureType: input.featureType,
            inputTokens: input.inputTokens ?? 0,
            cachedInputTokens: input.cachedInputTokens ?? 0,
            outputTokens: input.outputTokens ?? 0,
            estimatedCost: input.estimatedCost ?? "0.000000",
            internalCost: input.internalCost ?? "0.000000",
            resultStatus: input.resultStatus,
            metadata: input.metadata,
            createdAt: "2026-04-15T00:00:01.000Z"
          };
        }
      }
    });

    const created = await service.recordCodexRuntimeUsage({
      sessionId: "session-1",
      model: "gpt-5.4",
      featureType: "chat",
      inputTokens: 500,
      cachedInputTokens: 100,
      outputTokens: 50
    });

    expect(created.inputTokens).toBe(500);
    expect(created.cachedInputTokens).toBe(100);
    expect(created.outputTokens).toBe(50);
  });

  it("stores Codex per-turn usage without applying another delta", async () => {
    const service = new UsageIngestionService({
      costProfiles: {
        async getActiveByModel() {
          return profile;
        }
      },
      usageEvents: {
        async list() {
          return [{
            id: "usage-previous",
            sessionId: "session-1",
            model: "gpt-5.4",
            featureType: "chat",
            inputTokens: 9000,
            cachedInputTokens: 8000,
            outputTokens: 700,
            estimatedCost: "0.000000",
            internalCost: "0.000000",
            resultStatus: "success",
            metadata: {
              codexThreadId: "codex-thread-1",
              _codexRuntimeUsage: {
                version: 1,
                kind: "cumulative_snapshot",
                inputTokens: 9000,
                cachedInputTokens: 8000,
                outputTokens: 700,
                codexThreadId: "codex-thread-1"
              }
            },
            createdAt: "2026-04-15T00:00:00.000Z"
          }];
        },
        async create(input) {
          return {
            id: "usage-next",
            organizationId: input.organizationId,
            userId: input.userId,
            departmentIdSnapshot: input.departmentIdSnapshot,
            threadId: input.threadId,
            sessionId: input.sessionId,
            model: input.model,
            featureType: input.featureType,
            inputTokens: input.inputTokens ?? 0,
            cachedInputTokens: input.cachedInputTokens ?? 0,
            outputTokens: input.outputTokens ?? 0,
            estimatedCost: input.estimatedCost ?? "0.000000",
            internalCost: input.internalCost ?? "0.000000",
            resultStatus: input.resultStatus,
            metadata: input.metadata,
            createdAt: "2026-04-15T00:00:01.000Z"
          };
        }
      }
    });

    const created = await service.recordCodexRuntimeUsage({
      sessionId: "session-1",
      model: "gpt-5.4",
      featureType: "chat",
      inputTokens: 1200,
      cachedInputTokens: 800,
      outputTokens: 90,
      codexRuntimeUsageKind: "turn_delta",
      codexRuntimeCumulativeUsage: {
        inputTokens: 10_200,
        cachedInputTokens: 8800,
        outputTokens: 790
      },
      codexThreadId: "codex-thread-1"
    });

    expect(created.inputTokens).toBe(1200);
    expect(created.cachedInputTokens).toBe(800);
    expect(created.outputTokens).toBe(90);
    expect(created.metadata).toMatchObject({
      codexThreadId: "codex-thread-1",
      _codexRuntimeUsage: {
        kind: "turn_delta",
        inputTokens: 1200,
        cachedInputTokens: 800,
        outputTokens: 90,
        codexThreadId: "codex-thread-1",
        cumulative: {
          inputTokens: 10_200,
          cachedInputTokens: 8800,
          outputTokens: 790
        }
      }
    });
  });

  it("starts a new delta segment when the Codex thread id changes", async () => {
    const service = new UsageIngestionService({
      costProfiles: {
        async getActiveByModel() {
          return profile;
        }
      },
      usageEvents: {
        async list() {
          return [{
            id: "usage-previous",
            sessionId: "session-1",
            model: "gpt-5.4",
            featureType: "chat",
            inputTokens: 1000,
            cachedInputTokens: 600,
            outputTokens: 100,
            estimatedCost: "0.000000",
            internalCost: "0.000000",
            resultStatus: "success",
            metadata: {
              codexThreadId: "codex-thread-old",
              _codexRuntimeUsage: {
                version: 1,
                kind: "cumulative_snapshot",
                inputTokens: 10_000,
                cachedInputTokens: 8000,
                outputTokens: 900,
                codexThreadId: "codex-thread-old"
              }
            },
            createdAt: "2026-04-15T00:00:00.000Z"
          }];
        },
        async create(input) {
          return {
            id: "usage-next",
            organizationId: input.organizationId,
            userId: input.userId,
            departmentIdSnapshot: input.departmentIdSnapshot,
            threadId: input.threadId,
            sessionId: input.sessionId,
            model: input.model,
            featureType: input.featureType,
            inputTokens: input.inputTokens ?? 0,
            cachedInputTokens: input.cachedInputTokens ?? 0,
            outputTokens: input.outputTokens ?? 0,
            estimatedCost: input.estimatedCost ?? "0.000000",
            internalCost: input.internalCost ?? "0.000000",
            resultStatus: input.resultStatus,
            metadata: input.metadata,
            createdAt: "2026-04-15T00:00:01.000Z"
          };
        }
      }
    });

    const created = await service.recordCodexRuntimeUsage({
      sessionId: "session-1",
      model: "gpt-5.4",
      featureType: "chat",
      inputTokens: 3000,
      cachedInputTokens: 2000,
      outputTokens: 200,
      codexThreadId: "codex-thread-new"
    });

    expect(created.inputTokens).toBe(3000);
    expect(created.cachedInputTokens).toBe(2000);
    expect(created.outputTokens).toBe(200);
  });

  it("deduplicates cumulative snapshots across Agent Studio sessions for the same Codex thread", async () => {
    let previousCursor: {
      inputTokens: number;
      cachedInputTokens: number;
      outputTokens: number;
    } | undefined;
    let createdCount = 0;
    const service = new UsageIngestionService({
      costProfiles: {
        async getActiveByModel() {
          return profile;
        }
      },
      usageEvents: {
        async list() {
          return [];
        },
        async create(input) {
          throw new Error(`unexpected non-transactional create for ${input.sessionId}`);
        },
        async createCodexCumulative(input) {
          const eventInput = input.buildInput(previousCursor);
          const snapshot = (eventInput.metadata as {
            _codexRuntimeUsage: {
              inputTokens: number;
              cachedInputTokens: number;
              outputTokens: number;
            };
          })._codexRuntimeUsage;
          previousCursor = {
            inputTokens: Math.max(previousCursor?.inputTokens ?? 0, snapshot.inputTokens),
            cachedInputTokens: Math.max(previousCursor?.cachedInputTokens ?? 0, snapshot.cachedInputTokens),
            outputTokens: Math.max(previousCursor?.outputTokens ?? 0, snapshot.outputTokens)
          };
          createdCount += 1;
          return {
            id: `usage-${createdCount}`,
            organizationId: eventInput.organizationId,
            userId: eventInput.userId,
            departmentIdSnapshot: eventInput.departmentIdSnapshot,
            threadId: eventInput.threadId,
            sessionId: eventInput.sessionId,
            model: eventInput.model,
            featureType: eventInput.featureType,
            inputTokens: eventInput.inputTokens ?? 0,
            cachedInputTokens: eventInput.cachedInputTokens ?? 0,
            cacheWriteTokens: eventInput.cacheWriteTokens ?? 0,
            outputTokens: eventInput.outputTokens ?? 0,
            estimatedCost: eventInput.estimatedCost ?? "0.000000",
            internalCost: eventInput.internalCost ?? "0.000000",
            resultStatus: eventInput.resultStatus,
            metadata: eventInput.metadata,
            createdAt: `2026-07-27T0${createdCount}:00:00.000Z`
          };
        }
      }
    });

    await service.recordCodexRuntimeUsage({
      sessionId: "agent-session-old",
      model: "gpt-5.4",
      featureType: "chat",
      codexThreadId: "codex-thread-shared",
      inputTokens: 10_000,
      cachedInputTokens: 8_000,
      outputTokens: 500
    });
    const resumed = await service.recordCodexRuntimeUsage({
      sessionId: "agent-session-new",
      model: "gpt-5.4",
      featureType: "chat",
      codexThreadId: "codex-thread-shared",
      inputTokens: 11_200,
      cachedInputTokens: 8_900,
      outputTokens: 560
    });

    expect(resumed).toMatchObject({
      sessionId: "agent-session-new",
      inputTokens: 1200,
      cachedInputTokens: 900,
      outputTokens: 60
    });

    const stale = await service.recordCodexRuntimeUsage({
      sessionId: "agent-session-old",
      model: "gpt-5.4",
      featureType: "chat",
      codexThreadId: "codex-thread-shared",
      inputTokens: 10_500,
      cachedInputTokens: 8_500,
      outputTokens: 530
    });
    expect(stale).toMatchObject({
      inputTokens: 0,
      cachedInputTokens: 0,
      outputTokens: 0
    });
  });

  describe("time-of-day pricing", () => {
    const flash: CostProfileRecord = {
      ...profile,
      id: "cost_profile_deepseek_flash_global",
      model: "deepseek-flash",
      inputTokenPrice: "0.3",
      cachedInputTokenPrice: "0.006",
      cacheWriteTokenPrice: "0",
      outputTokenPrice: "1.2",
      internalCostMultiplier: "1",
      timeOfDayPricing: {
        timezone: "Asia/Shanghai",
        offPeakMultiplier: 0.5,
        peakWindows: [
          { weekdays: [1, 2, 3, 4, 5], start: "09:00", end: "12:00" },
          { weekdays: [1, 2, 3, 4, 5], start: "14:00", end: "18:00" }
        ]
      }
    };
    const usage = { inputTokens: 1_000_000, cachedInputTokens: 900_000, cacheWriteTokens: 0, cacheWriteTelemetryAvailable: true, outputTokens: 100_000 };

    it("charges list price at peak and the off-peak multiplier outside the peak windows", () => {
      // 100K uncached * 0.3 + 900K cached * 0.006 + 100K output * 1.2 per 1M = 0.03 + 0.0054 + 0.12
      expect(calculateEstimatedCost({ profile: flash, ...usage, pricedAt: new Date("2026-10-21T02:00:00Z") }))
        .toMatchObject({ estimatedCost: "0.155400", internalCost: "0.155400", pricingPeriod: "peak", timeOfDayMultiplier: 1 });
      expect(calculateEstimatedCost({ profile: flash, ...usage, pricedAt: new Date("2026-10-21T05:00:00Z") }))
        .toMatchObject({ estimatedCost: "0.077700", internalCost: "0.077700", pricingPeriod: "off_peak", timeOfDayMultiplier: 0.5 });
    });

    it("bounds cached input to input before applying the off-peak multiplier", () => {
      expect(calculateEstimatedCost({ profile: flash, inputTokens: 1_000, cachedInputTokens: 5_000, cacheWriteTokens: 0,
        cacheWriteTelemetryAvailable: true, outputTokens: 0, pricedAt: new Date("2026-10-24T02:00:00Z") }).estimatedCost)
        .toBe("0.000003");
    });

    it("prices a recorded event by its own time and keeps the config in cost metadata for the rollup", async () => {
      let rolledUp: any;
      const service = new UsageIngestionService({
        costProfiles: { async getActiveByModel() { return flash; } },
        usageEvents: {
          async list() { return []; },
          async create(input) { return { ...input, id: "usage-flash", createdAt: "2026-10-21T05:00:00.000Z" } as any; }
        },
        async afterRecord(event) { rolledUp = event; }
      });
      await service.record({ model: "deepseek-flash", featureType: "chat", createdAt: "2026-10-21T05:00:00.000Z",
        inputTokens: 1_000_000, cachedInputTokens: 900_000, outputTokens: 100_000 });
      expect(rolledUp.estimatedCost).toBe("0.077700");
      expect(rolledUp.metadata._costProfile).toMatchObject({ pricingPeriod: "off_peak", timeOfDayMultiplier: 0.5,
        timeOfDayPricing: flash.timeOfDayPricing });
    });

    it("prices Codex cumulative deltas, including after a thread switch, at the off-peak rate", async () => {
      const stored: any[] = [];
      const service = new UsageIngestionService({
        costProfiles: { async getActiveByModel() { return flash; } },
        usageEvents: {
          async list() { return []; },
          async create() { throw new Error("cumulative path expected"); },
          async createCodexCumulative({ codexThreadId, buildInput }) {
            const previous = stored.filter((event) => event.metadata.codexThreadId === codexThreadId).at(-1);
            const built = { ...buildInput(previous), createdAt: "2026-10-24T03:00:00.000Z" };
            stored.push(built);
            return built as any;
          }
        }
      });
      const snapshot = (inputTokens: number, cachedInputTokens: number, outputTokens: number) => ({
        model: "deepseek-flash", featureType: "chat", createdAt: "2026-10-24T03:00:00.000Z",
        inputTokens, cachedInputTokens, outputTokens });
      await service.recordCodexRuntimeUsage({ ...snapshot(1_000_000, 900_000, 100_000), codexThreadId: "thread-a" });
      await service.recordCodexRuntimeUsage({ ...snapshot(2_000_000, 1_800_000, 200_000), codexThreadId: "thread-a" });
      await service.recordCodexRuntimeUsage({ ...snapshot(1_000_000, 900_000, 100_000), codexThreadId: "thread-b" });
      expect(stored.map((event) => [event.inputTokens, event.estimatedCost, event.metadata._costProfile.pricingPeriod])).toEqual([
        [1_000_000, "0.077700", "off_peak"],
        [1_000_000, "0.077700", "off_peak"],
        [1_000_000, "0.077700", "off_peak"]
      ]);
    });
  });
});


describe("UsageIngestionService zero-usage failed turns", () => {
  it("records a failed answer without tokens as a complete zero-cost row that leaves the thread cursor alone", async () => {
    const created: any[] = [];
    const cumulative: any[] = [];
    let rolledUp: any;
    const service = new UsageIngestionService({
      costProfiles: { async getActiveByModel() { return profile; } },
      usageEvents: {
        async list() { return []; },
        async create(input) {
          created.push(input);
          return { ...input, id: "usage-zero", createdAt: "2026-10-25T14:42:21.000Z" } as any;
        },
        async createCodexCumulative({ codexThreadId, buildInput }) {
          const previous = cumulative.filter((event) => event.metadata.codexThreadId === codexThreadId).at(-1);
          const built = { ...buildInput(previous), createdAt: "2026-10-25T14:44:00.000Z" };
          cumulative.push(built);
          return built as any;
        }
      },
      async afterRecord(event) { rolledUp = event; }
    });
    const recorder = new UsageRecorder({ usageIngestion: service });

    await recorder.recordCodexUsage({ model: "gpt-5.4", featureType: "chat", userId: "user-1", threadId: "thread-1",
      usage: noModelUsageSnapshot("codex-thread"), resultStatus: "failed", metadata: { source: "chat_stream" } });

    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ inputTokens: 0, cachedInputTokens: 0, outputTokens: 0,
      estimatedCost: "0.000000", internalCost: "0.000000", resultStatus: "failed",
      metadata: { source: "chat_stream", codexThreadId: "codex-thread",
        _usageAccounting: { status: "complete", source: "no_model_usage" } } });
    expect(rolledUp).toMatchObject({ id: "usage-zero", resultStatus: "failed", inputTokens: 0 });
    expect(cumulative).toHaveLength(0);

    // The next real snapshot on the same Codex thread is still billed in full.
    await recorder.recordCodexUsage({ model: "gpt-5.4", featureType: "chat", codexThreadId: "codex-thread",
      usage: { inputTokens: 1_000, cachedInputTokens: 400, outputTokens: 50, kind: "cumulative_snapshot" }, resultStatus: "success" });
    expect(cumulative.map((event) => [event.inputTokens, event.cachedInputTokens, event.outputTokens])).toEqual([[1_000, 400, 50]]);
  });
});
