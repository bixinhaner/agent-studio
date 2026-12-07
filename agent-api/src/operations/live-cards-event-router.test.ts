import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";

import { createLiveCardsEventRouter } from "./live-cards-event-router.js";

function app(lines: string[], now = () => Date.parse("2026-12-08T03:00:00Z")) {
  const server = express();
  server.use(express.json());
  server.use((req, _res, next) => {
    (req as unknown as { currentUser: { id: string } }).currentUser = { id: "u1" };
    next();
  });
  server.use("/api/live-cards/events", createLiveCardsEventRouter({ now, log: (line) => lines.push(line) }));
  return server;
}

describe("Live Cards event router", () => {
  it("logs known events as one line per batch and drops unknown ones", async () => {
    const lines: string[] = [];
    const response = await request(app(lines))
      .post("/api/live-cards/events")
      .send({ events: [{ type: "table_copy", surface: "kpi", thread_id: "t1" }, { type: "keylogger", surface: "x" }, { type: "render_failed", detail: "Unknown component" }] });
    expect(response.status).toBe(202);
    expect(response.body).toEqual({ ok: true, accepted: 2 });
    expect(lines).toHaveLength(1);
    expect(lines[0].startsWith("[live-cards-event] ")).toBe(true);
    const logged = JSON.parse(lines[0].slice("[live-cards-event] ".length));
    expect(logged.user_id).toBe("u1");
    expect(logged.events.map((event: { type: string }) => event.type)).toEqual(["table_copy", "render_failed"]);
  });

  it("rejects malformed bodies and caps batches per user", async () => {
    const lines: string[] = [];
    const server = app(lines);
    expect((await request(server).post("/api/live-cards/events").send({ events: [] })).status).toBe(400);
    let dropped = 0;
    for (let index = 0; index < 62; index += 1) {
      const response = await request(server).post("/api/live-cards/events").send({ events: [{ type: "tab_switch" }] });
      if (response.body.dropped) dropped += 1;
    }
    expect(lines).toHaveLength(60);
    expect(dropped).toBe(2);
  });
});
