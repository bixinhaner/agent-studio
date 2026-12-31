import type { AddressInfo } from "node:net";
import express from "express";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createConversationAuditRouter } from "./conversation-audit-router.js";

describe("GET /conversations with the summary index", () => {
  afterEach(() => vi.restoreAllMocks());

  it("still returns the list when refreshing summaries fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const db = {
      $executeRawUnsafe: vi.fn(async () => {
        throw Object.assign(new Error("invalid input syntax for type json"), { code: "P2010" });
      }),
      $queryRawUnsafe: vi.fn(async (sql: string) =>
        sql.includes("COUNT(*)") ? [{ totalThreads: 1, uniqueUsers: 1 }] : [{ summary: { id: "t1", title: "任务" } }]
      )
    };
    const app = express().use(createConversationAuditRouter({ db: db as never, summaryIndex: true }));
    const server = app.listen(0);
    try {
      const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/conversations`);
      const body = await response.json();
      expect(response.status).toBe(200);
      expect(body.conversations).toEqual([{ id: "t1", title: "任务" }]);
      expect(body.page.totalItems).toBe(1);
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      server.close();
    }
  });
});
