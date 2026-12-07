import { apiBase, authHeaders } from "./api";

/**
 * What readers do with Live Cards (copying a table, opening a collapsed
 * section, clicking a button…) and the cards that failed to render. Events
 * are batched and sent to the service log; nothing about the card's content
 * leaves the browser, only the event type, the card's surface id and thread.
 */
export type LiveCardsEvent = {
  type: string;
  surface?: string;
  thread_id?: string | null;
  detail?: string;
};

const FLUSH_MS = 8000;
const MAX_QUEUE = 50;

let queue: (LiveCardsEvent & { at: string })[] = [];
let timer: number | undefined;
let listening = false;

function send(events: typeof queue, viaBeacon: boolean): void {
  if (!events.length) return;
  const body = JSON.stringify({ events });
  try {
    if (viaBeacon && typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function" && !Object.keys(authHeaders()).length) {
      navigator.sendBeacon(`${apiBase()}/api/live-cards/events`, new Blob([body], { type: "application/json" }));
      return;
    }
    if (typeof fetch !== "function") return;
    void fetch(`${apiBase()}/api/live-cards/events`, {
      method: "POST",
      credentials: "include",
      keepalive: true,
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body
    }).catch(() => undefined);
  } catch {
    // Telemetry must never affect the page.
  }
}

export function flushLiveCardsEvents(viaBeacon = false): void {
  if (timer !== undefined) {
    window.clearTimeout(timer);
    timer = undefined;
  }
  const events = queue;
  queue = [];
  send(events, viaBeacon);
}

export function trackLiveCardsEvent(event: LiveCardsEvent): void {
  if (typeof window === "undefined") return;
  if (queue.length >= MAX_QUEUE) return;
  queue.push({ ...event, at: new Date().toISOString() });
  if (!listening) {
    listening = true;
    window.addEventListener("pagehide", () => flushLiveCardsEvents(true));
  }
  if (timer === undefined) timer = window.setTimeout(() => flushLiveCardsEvents(), FLUSH_MS);
}

/** Test hook. */
export function pendingLiveCardsEvents(): readonly LiveCardsEvent[] {
  return queue;
}
