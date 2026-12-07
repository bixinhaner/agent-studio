import { Router, type Request, type Response } from "express";
import { z } from "zod";

import { createReportRateLimiter } from "./report-rate-limiter.js";

/**
 * Live Cards usage: what readers do with cards (copy or download a table,
 * open a collapsed section, switch a tab, click a button or link, change an
 * input) and cards that failed to render. The browser batches events; each
 * accepted batch is written to the service log as one JSON line
 * (`[live-cards-event]`), with no card content, so it needs no table.
 */

const EVENT_TYPES = [
  "table_copy",
  "table_csv",
  "code_copy",
  "chart_data",
  "collapsible_open",
  "diagnosis_open",
  "checklist_tick",
  "image_zoom",
  "tab_switch",
  "link_open",
  "button_click",
  "calculator_input",
  "input_change",
  "render_failed"
] as const;

const eventSchema = z.object({
  type: z.enum(EVENT_TYPES),
  surface: z.string().trim().max(80).optional().nullable(),
  thread_id: z.string().trim().max(200).optional().nullable(),
  detail: z.string().trim().max(200).optional().nullable(),
  at: z.string().trim().max(40).optional().nullable()
});

const batchSchema = z.object({ events: z.array(z.unknown()).min(1).max(50) });

export function createLiveCardsEventRouter(options: { now?: () => number; log?: (line: string) => void } = {}): Router {
  const now = options.now ?? Date.now;
  const log = options.log ?? ((line: string) => console.log(line));
  // Batches, not single events: 60 per user per 10 minutes is far above real use.
  const limiter = createReportRateLimiter({ now, maxPerWindow: 60, duplicateWindowMs: 0 });
  const router = Router();

  router.post("/", (req: Request, res: Response) => {
    const parsed = batchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ detail: "Invalid Live Cards events" });
      return;
    }
    const userId = req.currentUser?.id ?? "anonymous";
    const at = limiter.accept(userId, String(now()));
    if (at === undefined) {
      res.status(202).json({ ok: true, dropped: true });
      return;
    }
    const events = parsed.data.events.flatMap((raw) => {
      const event = eventSchema.safeParse(raw);
      return event.success ? [event.data] : [];
    });
    if (events.length) {
      log(
        `[live-cards-event] ${JSON.stringify({
          at: new Date(at).toISOString(),
          user_id: userId,
          organization_id: req.currentOrganization?.id,
          events: events.map((event) => ({
            type: event.type,
            surface: event.surface || undefined,
            thread_id: event.thread_id || undefined,
            detail: event.detail || undefined,
            at: event.at || undefined
          }))
        })}`
      );
    }
    res.status(202).json({ ok: true, accepted: events.length });
  });

  return router;
}
