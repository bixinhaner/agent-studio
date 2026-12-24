import { describe, expect, it } from "vitest";

import { buildOperationsInsights, buildQuotaTrendFields } from "./operations-insights.js";
import type { SessionRecord } from "../persistence/session-repository.js";
import type { UsageEventRecord } from "../persistence/usage-event-repository.js";

function makeUsageEvent(input: Partial<UsageEventRecord> & Pick<UsageEventRecord, "id" | "model" | "featureType" | "createdAt">): UsageEventRecord {
  return {
    id: input.id,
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
    resultStatus: input.resultStatus ?? "success",
    metadata: input.metadata,
    createdAt: input.createdAt
  };
}

function makeSession(input: Partial<SessionRecord> & Pick<SessionRecord, "sessionId" | "model" | "reasoningEffort" | "workspace" | "createdAt" | "updatedAt">): SessionRecord {
  return {
    sessionId: input.sessionId,
    organizationId: input.organizationId,
    userId: input.userId,
    threadId: input.threadId,
    model: input.model,
    reasoningEffort: input.reasoningEffort,
    workspace: input.workspace,
    codexRunConfig: input.codexRunConfig,
    codexThreadId: input.codexThreadId,
    providerSnapshot: input.providerSnapshot,
    createdAt: input.createdAt,
    updatedAt: input.updatedAt
  };
}

describe("buildOperationsInsights", () => {
  it("uses the latest hourly quota snapshot and same-reset daily delta", () => {
    const snapshots = ([
      ["2026-04-14T15:00:00.000Z", 42, "2026-04-19T01:00:00.000Z"],
      ["2026-04-15T01:00:00.000Z", 48, "2026-04-19T01:00:00.000Z"],
      ["2026-04-15T13:00:00.000Z", 51, "2026-04-19T01:00:01.000Z"],
      ["2026-04-16T01:00:00.000Z", 0, "2026-04-26T01:00:00.000Z"],
      ["2026-04-16T13:00:00.000Z", 2, "2026-04-26T01:00:01.000Z"]
    ] as const).map(([observedAt, usedPercent], index) => ({
      id: `quota-${index}`,
      credentialHash: "credential-a",
      limitId: "codex",
      resetAt: [
        "2026-04-19T01:00:00.000Z",
        "2026-04-19T01:00:00.000Z",
        "2026-04-19T01:00:01.000Z",
        "2026-04-26T01:00:00.000Z",
        "2026-04-26T01:00:01.000Z"
      ][index],
      windowDurationMins: 10080,
      usedPercent,
      remainingPercent: 100 - usedPercent,
      ordinaryUsageAllowed: true,
      observedAt,
      sampleBucket: observedAt
    }));

    expect(buildQuotaTrendFields(snapshots, "Asia/Shanghai")).toEqual(
      new Map([
        ["2026-04-14", { quotaUsedPercent: 42, quotaDeltaPercent: 0, quotaResetAt: null, quotaResetEarly: false }],
        ["2026-04-15", { quotaUsedPercent: 51, quotaDeltaPercent: 3, quotaResetAt: null, quotaResetEarly: false }],
        ["2026-04-16", { quotaUsedPercent: 2, quotaDeltaPercent: 2, quotaResetAt: "2026-04-16T01:00:00.000Z", quotaResetEarly: true }]
      ])
    );
  });

  function quotaSnapshots(rows: ReadonlyArray<readonly [string, number, string, number?]>) {
    return rows.map(([observedAt, usedPercent, resetAt, windowDurationMins], index) => ({
      id: `quota-${index}`,
      credentialHash: "credential-a",
      limitId: "codex",
      resetAt,
      windowDurationMins: windowDurationMins ?? 10080,
      usedPercent,
      remainingPercent: 100 - usedPercent,
      ordinaryUsageAllowed: true,
      observedAt,
      sampleBucket: observedAt
    }));
  }

  it("keeps counting when upstream moves resetsAt without resetting usage", () => {
    const snapshots = quotaSnapshots([
      ["2026-10-07T01:00:00.000Z", 20, "2026-10-09T23:53:56.000Z"],
      ["2026-10-07T02:00:00.000Z", 21, "2026-10-09T23:53:56.000Z"],
      // Window start (10-03) is before the previous reading, and usage did not drop.
      ["2026-10-07T03:00:00.000Z", 22, "2026-10-10T05:00:00.000Z"],
      ["2026-10-07T04:00:00.000Z", 24, "2026-10-10T05:00:00.000Z"]
    ]);

    expect(buildQuotaTrendFields(snapshots, "Asia/Shanghai").get("2026-10-07")).toEqual({
      quotaUsedPercent: 24,
      quotaDeltaPercent: 4,
      quotaResetAt: null,
      quotaResetEarly: false
    });
  });

  it("does not attribute usage accumulated during a snapshot gap to the first day after it", () => {
    // Mirrors production: no snapshots between 09-24 and 09-30 while the window reset on 09-27.
    const snapshots = quotaSnapshots([
      ["2026-09-24T10:00:00.000Z", 74, "2026-09-26T17:00:43.000Z"],
      ["2026-09-30T02:00:00.000Z", 41, "2026-10-03T17:00:43.000Z"],
      ["2026-09-30T08:00:00.000Z", 44, "2026-10-03T17:00:43.000Z"]
    ]);

    expect(buildQuotaTrendFields(snapshots, "Asia/Shanghai").get("2026-09-30")).toEqual({
      quotaUsedPercent: 44,
      quotaDeltaPercent: 3,
      quotaResetAt: "2026-09-26T17:00:43.000Z",
      quotaResetEarly: false
    });
  });

  it("derives the reset time from the upstream window length and sampling interval", () => {
    const snapshots = quotaSnapshots([
      // Daily window sampled every 3 hours.
      ["2026-10-06T14:00:00.000Z", 50, "2026-10-07T06:00:00.000Z", 1440],
      ["2026-10-06T17:00:00.000Z", 60, "2026-10-07T06:00:00.000Z", 1440],
      ["2026-10-07T05:00:00.000Z", 80, "2026-10-07T06:00:00.000Z", 1440],
      ["2026-10-07T08:00:00.000Z", 5, "2026-10-08T06:00:00.000Z", 1440]
    ]);

    expect(buildQuotaTrendFields(snapshots, "Asia/Shanghai", 3 * 60 * 60_000).get("2026-10-07")).toEqual({
      quotaUsedPercent: 5,
      // Old window 50% (adjacent 3h sample before midnight) -> 80%, then new window 0% -> 5%.
      quotaDeltaPercent: 35,
      quotaResetAt: "2026-10-07T06:00:00.000Z",
      quotaResetEarly: false
    });
  });

  it("sums consumption before and after a mid-day quota reset", () => {
    // Mirrors production on 2026-10-07 (Asia/Shanghai): the weekly window reset early
    // at 11:28 local time while the previous window was at 14%.
    const snapshots = ([
      ["2026-10-06T15:45:00.000Z", 12, "2026-10-09T23:53:56.000Z"],
      ["2026-10-06T16:45:00.000Z", 13, "2026-10-09T23:53:56.000Z"],
      ["2026-10-07T02:25:00.000Z", 14, "2026-10-09T23:53:57.000Z"],
      ["2026-10-07T03:25:00.000Z", 14, "2026-10-09T23:53:56.000Z"],
      ["2026-10-07T04:25:00.000Z", 0, "2026-10-14T03:28:42.000Z"],
      ["2026-10-07T08:48:00.000Z", 1, "2026-10-14T03:28:42.000Z"],
      ["2026-10-07T11:48:00.000Z", 2, "2026-10-14T03:28:43.000Z"]
    ] as const).map(([observedAt, usedPercent, resetAt], index) => ({
      id: `quota-${index}`,
      credentialHash: "credential-a",
      limitId: "codex",
      resetAt,
      windowDurationMins: 10080,
      usedPercent,
      remainingPercent: 100 - usedPercent,
      ordinaryUsageAllowed: true,
      observedAt,
      sampleBucket: observedAt
    }));

    expect(buildQuotaTrendFields(snapshots, "Asia/Shanghai").get("2026-10-07")).toEqual({
      quotaUsedPercent: 2,
      // Old window 12% -> 14% (adjacent sample across midnight) plus new window 0% -> 2%.
      quotaDeltaPercent: 4,
      quotaResetAt: "2026-10-07T03:28:42.000Z",
      quotaResetEarly: true
    });
  });

  it("treats lazily started windows after an early reset as one reset", () => {
    // Mirrors production on 2026-10-03: until the first request, upstream reports
    // resetsAt = read time + 7 days, so every idle read carries a different resetsAt.
    const snapshots = quotaSnapshots([
      ["2026-10-02T19:44:00.000Z", 51, "2026-10-03T17:00:42.000Z"],
      ["2026-10-02T20:44:00.000Z", 51, "2026-10-03T17:00:43.000Z"],
      ["2026-10-02T21:44:00.000Z", 0, "2026-10-09T21:44:52.000Z"],
      ["2026-10-02T22:44:00.000Z", 0, "2026-10-09T22:44:52.000Z"],
      ["2026-10-03T00:44:00.000Z", 0, "2026-10-09T23:53:56.000Z"],
      ["2026-10-03T04:44:00.000Z", 1, "2026-10-09T23:53:57.000Z"]
    ]);

    expect(buildQuotaTrendFields(snapshots, "Asia/Shanghai").get("2026-10-03")).toEqual({
      quotaUsedPercent: 1,
      quotaDeltaPercent: 1,
      // The old window would have expired on 10-04, so this was an early reset no later than 05:44 local.
      quotaResetAt: "2026-10-02T21:44:00.000Z",
      quotaResetEarly: true
    });
  });

  it("counts answers that waited on the model service without changing the success rate", () => {
    const usageEvents = [
      makeUsageEvent({
        id: "evt-waited",
        organizationId: "org-a",
        userId: "user-a",
        threadId: "thread-a",
        sessionId: "session-a",
        model: "gpt-6.2-sol",
        featureType: "chat",
        resultStatus: "success",
        metadata: { source: "action_connector_chat_stream", upstreamWaits: { count: 2, totalWaitMs: 630_000 } },
        createdAt: "2026-04-15T02:00:00.000Z"
      }),
      makeUsageEvent({
        id: "evt-plain",
        organizationId: "org-a",
        userId: "user-a",
        threadId: "thread-a",
        sessionId: "session-a",
        model: "gpt-6.2-sol",
        featureType: "chat",
        resultStatus: "success",
        metadata: { source: "chat_stream", upstreamWaits: {} },
        createdAt: "2026-04-15T03:00:00.000Z"
      })
    ];
    const response = buildOperationsInsights({
      usageEvents,
      sessionsById: new Map(),
      organizationsById: new Map(),
      usersById: new Map(),
      departmentsById: new Map(),
      filters: { days: 30, timeZone: "Asia/Shanghai", sessionPage: 1, sessionPageSize: 20 },
      now: new Date("2026-04-16T00:00:00.000Z")
    });
    expect(response.summary).toMatchObject({
      successfulRequestCount: 2,
      successRate: 1,
      upstreamWaitedRequestCount: 1,
      upstreamWaitCount: 2,
      upstreamWaitTotalMs: 630_000
    });
    expect(response.sessions.items[0]).toMatchObject({ sessionId: "session-a", upstreamWaitCount: 2 });
  });

  it("aggregates chat and external API usage into user, organization, path, and session views", () => {
    const usageEvents = [
      makeUsageEvent({
        id: "evt-chat-1",
        organizationId: "org-a",
        userId: "user-a",
        departmentIdSnapshot: "dept-a",
        threadId: "thread-a",
        sessionId: "sess-a",
        model: "gpt-5.4-mini",
        featureType: "chat",
        inputTokens: 120,
        cachedInputTokens: 30,
        outputTokens: 80,
        estimatedCost: "1.250000",
        internalCost: "2.500000",
        metadata: {
          source: "chat_stream",
          _costProfile: { costCompleteness: "partial_missing_cache_write_tokens" }
        },
        createdAt: "2026-04-15T01:00:00.000Z"
      }),
      makeUsageEvent({
        id: "evt-chat-2",
        organizationId: "org-a",
        userId: "user-a",
        departmentIdSnapshot: "dept-a",
        threadId: "thread-a",
        sessionId: "sess-a",
        model: "gpt-5.4-mini",
        featureType: "chat",
        inputTokens: 60,
        cachedInputTokens: 10,
        outputTokens: 40,
        estimatedCost: "0.500000",
        internalCost: "1.000000",
        metadata: { source: "chat_stream" },
        createdAt: "2026-04-15T02:00:00.000Z"
      }),
      makeUsageEvent({
        id: "evt-api-1",
        organizationId: "org-b",
        featureType: "external_openai_api",
        sessionId: "ext-1",
        model: "gpt-4o-mini",
        inputTokens: 90,
        outputTokens: 50,
        estimatedCost: "0.800000",
        internalCost: "1.600000",
        metadata: {
          source: "openai_compatible_api",
          integrationSlug: "partner-gateway"
        },
        createdAt: "2026-04-15T05:00:00.000Z"
      })
    ];

    const sessions = new Map<string, SessionRecord>([
      [
        "sess-a",
        makeSession({
          sessionId: "sess-a",
          organizationId: "org-a",
          userId: "user-a",
          threadId: "thread-a",
          model: "gpt-5.4-mini",
          reasoningEffort: "medium",
          workspace: "/tmp/workspace-a",
          createdAt: "2026-04-15T00:50:00.000Z",
          updatedAt: "2026-04-15T02:00:00.000Z",
          providerSnapshot: {
            version: 1,
            kind: "azure_openai",
            source: "integration",
            integrationInstanceId: "int-azure",
            integrationSlug: "azure-openai",
            config: {
              providerKind: "azure_openai",
              baseUrl: "https://example.openai.azure.com/openai",
              azureApiVersion: "2025-04-01-preview",
              defaultModel: "gpt-5.4-mini",
              defaultReasoningEffort: "medium"
            },
            secrets: {},
            runtimeOptions: {}
          }
        })
      ]
    ]);

    const response = buildOperationsInsights({
      usageEvents,
      sessionsById: sessions,
      organizationsById: new Map([
        ["org-a", { id: "org-a", slug: "alpha", name: "Alpha Corp", type: "customer", status: "active", createdAt: "", updatedAt: "" }],
        ["org-b", { id: "org-b", slug: "beta", name: "Beta Inc", type: "customer", status: "active", createdAt: "", updatedAt: "" }]
      ]),
      usersById: new Map([["user-a", { id: "user-a", displayName: "Alice", email: "alice@example.com", createdAt: "", updatedAt: "" }]]),
      departmentsById: new Map([["dept-a", { id: "dept-a", externalId: "dept-a", name: "Customer Success", sortOrder: 1, status: "active", createdAt: "", updatedAt: "" }]]),
      filters: {
        days: 30,
        timeZone: "Asia/Shanghai",
        sessionPage: 1,
        sessionPageSize: 20
      },
      now: new Date("2026-04-16T00:00:00.000Z")
    });

    expect(response.summary.totalSessions).toBe(2);
    expect(response.summary.totalOrganizations).toBe(2);
    expect(response.summary.totalUsers).toBe(1);
    expect(response.summary.totalRequests).toBe(3);
    expect(response.summary.totalTokens).toBe(440);
    expect(response.summary.internalCost).toBe("5.100000");
    expect(response.summary.avgInternalCostPerRequest).toBe("1.700000");
    expect(response.summary.incompleteCostRequestCount).toBe(1);

    expect(response.breakdowns.paths[0]?.label).toBe("AI 助手工作台 · 管理台集成 · Azure OpenAI · azure-openai");
    expect(response.breakdowns.entries.map((item) => item.label)).toContain("外部 OpenAI API");

    expect(response.organizations[0]).toMatchObject({
      organizationName: "Alpha Corp",
      sessionCount: 1,
      requestCount: 2,
      topModel: "gpt-5.4-mini"
    });

    expect(response.users[0]).toMatchObject({
      userName: "Alice",
      organizationName: "Alpha Corp",
      sessionCount: 1
    });

    expect(response.sessions.items[0]).toMatchObject({
      sessionId: "ext-1",
      pathLabel: "外部 OpenAI API · partner-gateway"
    });
    expect(response.sessions.items[1]).toMatchObject({
      sessionId: "sess-a",
      userName: "Alice",
      pathLabel: "AI 助手工作台 · 管理台集成 · Azure OpenAI · azure-openai",
      requestCount: 2,
      totalTokens: 300
    });
  });

  it("keeps security review usage out of business activity and the session ledger", () => {
    const usageEvents = [
      makeUsageEvent({
        id: "evt-chat",
        organizationId: "org-a",
        userId: "user-a",
        threadId: "thread-a",
        sessionId: "session-a",
        model: "gpt-5.6",
        featureType: "chat",
        inputTokens: 1000,
        cachedInputTokens: 500,
        outputTokens: 200,
        estimatedCost: "1.200000",
        internalCost: "0.120000",
        metadata: { source: "chat_stream" },
        createdAt: "2026-04-15T01:00:00.000Z"
      }),
      makeUsageEvent({
        id: "evt-review-failed-retry",
        organizationId: "org-a",
        userId: "user-a",
        threadId: "thread-a",
        model: "gpt-5.6",
        featureType: "security_review",
        resultStatus: "failed",
        metadata: { source: "conversation_security_review", reviewId: "review-a" },
        createdAt: "2026-04-15T01:01:00.000Z"
      }),
      makeUsageEvent({
        id: "evt-review-success",
        organizationId: "org-a",
        userId: "user-a",
        threadId: "thread-a",
        model: "gpt-5.6",
        featureType: "security_review",
        inputTokens: 300,
        cachedInputTokens: 100,
        outputTokens: 40,
        estimatedCost: "0.300000",
        internalCost: "0.030000",
        metadata: { source: "conversation_security_review", reviewId: "review-a" },
        createdAt: "2026-04-15T01:02:00.000Z"
      }),
      makeUsageEvent({
        id: "evt-review-failed-terminal",
        organizationId: "org-a",
        userId: "user-b",
        threadId: "thread-b",
        model: "gpt-5.6",
        featureType: "security_review",
        resultStatus: "failed",
        metadata: { source: "conversation_security_review", reviewId: "review-b" },
        createdAt: "2026-04-15T01:03:00.000Z"
      })
    ];

    const response = buildOperationsInsights({
      usageEvents,
      sessionsById: new Map(),
      organizationsById: new Map([
        ["org-a", { id: "org-a", slug: "alpha", name: "Alpha Corp", type: "internal", status: "active", createdAt: "", updatedAt: "" }]
      ]),
      usersById: new Map([
        ["user-a", { id: "user-a", displayName: "Alice", email: "alice@example.com", createdAt: "", updatedAt: "" }],
        ["user-b", { id: "user-b", displayName: "Bob", email: "bob@example.com", createdAt: "", updatedAt: "" }]
      ]),
      departmentsById: new Map(),
      filters: {
        days: 30,
        timeZone: "Asia/Shanghai",
        sessionPage: 1,
        sessionPageSize: 20
      },
      now: new Date("2026-04-16T00:00:00.000Z")
    });

    expect(response.summary).toMatchObject({
      totalOrganizations: 1,
      totalUsers: 1,
      totalSessions: 1,
      totalRequests: 1,
      totalTokens: 1200,
      estimatedCost: "1.200000",
      internalCost: "0.120000"
    });
    expect(response.trends).toEqual([
      expect.objectContaining({
        sessionCount: 1,
        requestCount: 1,
        totalTokens: 1200
      })
    ]);
    expect(response.breakdowns.entries.map((item) => item.key)).not.toContain("security_review");
    expect(response.sessions).toMatchObject({
      totalItems: 1,
      items: [expect.objectContaining({ sessionId: "session-a", requestCount: 1 })]
    });
    expect(response.securityReview).toEqual({
      reviewJobCount: 2,
      successfulReviewCount: 1,
      recoveredReviewCount: 1,
      unsuccessfulReviewCount: 1,
      failedAttemptCount: 2,
      affectedThreadCount: 2,
      affectedUserCount: 2,
      inputTokens: 300,
      cachedInputTokens: 100,
      outputTokens: 40,
      totalTokens: 340,
      estimatedCost: "0.300000",
      internalCost: "0.030000"
    });
  });

  it("counts Codex background memory work in cost and tokens but not as questions or sessions", () => {
    const usageEvents = [
      makeUsageEvent({
        id: "evt-chat",
        organizationId: "org-a",
        userId: "user-a",
        threadId: "thread-a",
        sessionId: "session-a",
        model: "deepseek-flash",
        featureType: "chat",
        inputTokens: 1000,
        outputTokens: 200,
        estimatedCost: "1.000000",
        internalCost: "0.100000",
        metadata: { source: "chat_stream" },
        createdAt: "2026-04-15T01:00:00.000Z"
      }),
      ...["memory_agent", "outside_rollout"].map((backgroundKind, index) => makeUsageEvent({
        id: `evt-background-${index}`,
        organizationId: "org-a",
        userId: "user-a",
        model: "deepseek-flash",
        featureType: "codex_background",
        inputTokens: 500,
        outputTokens: 100,
        estimatedCost: "0.500000",
        internalCost: "0.050000",
        metadata: { source: "codex_background", backgroundKind },
        createdAt: `2026-04-15T01:0${index + 1}:00.000Z`
      }))
    ];

    const response = buildOperationsInsights({
      usageEvents,
      sessionsById: new Map(),
      organizationsById: new Map([
        ["org-a", { id: "org-a", slug: "alpha", name: "Alpha Corp", type: "internal", status: "active", createdAt: "", updatedAt: "" }]
      ]),
      usersById: new Map([["user-a", { id: "user-a", displayName: "Alice", email: "alice@example.com", createdAt: "", updatedAt: "" }]]),
      departmentsById: new Map(),
      filters: { days: 30, timeZone: "Asia/Shanghai", sessionPage: 1, sessionPageSize: 20 },
      now: new Date("2026-04-16T00:00:00.000Z")
    });

    expect(response.summary).toMatchObject({
      totalSessions: 1,
      totalRequests: 1,
      totalTokens: 2400,
      estimatedCost: "2.000000",
      internalCost: "0.200000"
    });
    expect(response.trends).toEqual([expect.objectContaining({ sessionCount: 1, requestCount: 1, totalTokens: 2400 })]);
    expect(response.users[0]).toMatchObject({ userId: "user-a", requestCount: 1, sessionCount: 1, totalTokens: 2400 });
    expect(response.organizations[0]).toMatchObject({ requestCount: 1, sessionCount: 1 });
    expect(response.breakdowns.entries.find((item) => item.key === "codex_background")).toMatchObject({ requestCount: 0, totalTokens: 1200 });
    expect(response.sessions).toMatchObject({ totalItems: 1, items: [expect.objectContaining({ sessionId: "session-a", requestCount: 1 })] });
  });

  it("reports user-stopped and caller-disconnected answers separately from failed answers", () => {
    const statuses = ["success", "success", "success", "failed", "cancelled", "cancelled", "client_disconnected"];
    const usageEvents = [
      ...statuses.map((resultStatus, index) => makeUsageEvent({
        id: `evt-${index}`,
        organizationId: "org-a",
        userId: "user-a",
        threadId: "thread-a",
        sessionId: "session-a",
        model: "deepseek-flash",
        featureType: "chat",
        resultStatus,
        inputTokens: 100,
        cachedInputTokens: 60,
        outputTokens: 10,
        metadata: { source: "chat_stream" },
        createdAt: `2026-04-15T01:0${index}:00.000Z`
      })),
      makeUsageEvent({
        id: "evt-next-day-stopped",
        organizationId: "org-a",
        userId: "user-a",
        threadId: "thread-a",
        sessionId: "session-a",
        model: "deepseek-flash",
        featureType: "chat",
        resultStatus: "cancelled",
        inputTokens: 100,
        metadata: { source: "chat_stream" },
        createdAt: "2026-04-15T20:00:00.000Z"
      }),
      makeUsageEvent({
        id: "evt-background",
        organizationId: "org-a",
        userId: "user-a",
        model: "deepseek-flash",
        featureType: "codex_background",
        resultStatus: "failed",
        metadata: { source: "codex_background", backgroundKind: "memory_agent" },
        createdAt: "2026-04-15T01:09:00.000Z"
      })
    ];

    const response = buildOperationsInsights({
      usageEvents,
      sessionsById: new Map(),
      organizationsById: new Map([
        ["org-a", { id: "org-a", slug: "alpha", name: "Alpha Corp", type: "internal", status: "active", createdAt: "", updatedAt: "" }]
      ]),
      usersById: new Map([["user-a", { id: "user-a", displayName: "Alice", email: "alice@example.com", createdAt: "", updatedAt: "" }]]),
      departmentsById: new Map(),
      filters: { days: 30, timeZone: "Asia/Shanghai", sessionPage: 1, sessionPageSize: 20 },
      now: new Date("2026-04-16T00:00:00.000Z")
    });

    expect(response.summary).toMatchObject({
      totalRequests: 8,
      successfulRequestCount: 3,
      failedRequestCount: 1,
      cancelledRequestCount: 3,
      callerDisconnectedRequestCount: 1,
      successRate: 0.75
    });
    // Days follow the local time zone: 20:00 UTC on 04-15 is 04-16 in Shanghai.
    expect(response.trends).toEqual([
      expect.objectContaining({
        day: "2026-04-15",
        requestCount: 7,
        successfulRequestCount: 3,
        failedRequestCount: 1,
        cancelledRequestCount: 2,
        callerDisconnectedRequestCount: 1,
        successRate: 0.75,
        cacheShare: 0.6
      }),
      expect.objectContaining({
        day: "2026-04-16",
        requestCount: 1,
        successfulRequestCount: 0,
        failedRequestCount: 0,
        cancelledRequestCount: 1,
        successRate: null,
        cacheShare: 0
      })
    ]);
  });

  it("labels Zendesk usage as a first-class operations analytics source", () => {
    const usageEvents = [
      makeUsageEvent({
        id: "evt-zendesk-1",
        organizationId: "org-z",
        userId: "zendesk-bot:zendesk-1",
        threadId: "thread-zendesk-45268",
        sessionId: "zendesk:zendesk-1:ticket:45268",
        model: "gpt-5.5",
        featureType: "chat",
        inputTokens: 1000,
        cachedInputTokens: 200,
        outputTokens: 300,
        estimatedCost: "0.750000",
        internalCost: "1.500000",
        metadata: {
          source: "zendesk",
          actorName: "Zendesk 自动回复",
          integrationSlug: "zendesk-main",
          ticketId: "45268",
          runId: "run-zendesk-1"
        },
        createdAt: "2026-04-15T06:00:00.000Z"
      })
    ];

    const response = buildOperationsInsights({
      usageEvents,
      sessionsById: new Map(),
      organizationsById: new Map([
        ["org-z", { id: "org-z", slug: "zeta", name: "Zeta Support", type: "customer", status: "active", createdAt: "", updatedAt: "" }]
      ]),
      usersById: new Map(),
      departmentsById: new Map(),
      filters: {
        days: 30,
        timeZone: "Asia/Shanghai",
        sessionPage: 1,
        sessionPageSize: 20
      },
      now: new Date("2026-04-16T00:00:00.000Z")
    });

    expect(response.summary.totalSessions).toBe(1);
    expect(response.summary.totalUsers).toBe(1);
    expect(response.breakdowns.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: "zendesk",
          label: "Zendesk 自动回复",
          requestCount: 1
        })
      ])
    );
    expect(response.breakdowns.paths).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: "zendesk:zendesk-main",
          label: "Zendesk 自动回复 · zendesk-main",
          totalTokens: 1300
        })
      ])
    );
    expect(response.users[0]).toMatchObject({
      userId: "zendesk-bot:zendesk-1",
      userName: "Zendesk 自动回复",
      organizationName: "Zeta Support"
    });
    expect(response.sessions.items[0]).toMatchObject({
      sessionId: "zendesk:zendesk-1:ticket:45268",
      threadId: "thread-zendesk-45268",
      userName: "Zendesk 自动回复",
      pathLabel: "Zendesk 自动回复 · zendesk-main",
      totalTokens: 1300
    });
  });
});
