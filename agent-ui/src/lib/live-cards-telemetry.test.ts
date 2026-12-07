import { afterEach, describe, expect, it, vi } from "vitest";
import { flushLiveCardsEvents, pendingLiveCardsEvents, trackLiveCardsEvent } from "./live-cards-telemetry";

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("Live Cards telemetry", () => {
  it("batches events and sends them together, without card content", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => new Response(null, { status: 202 }));
    vi.stubGlobal("fetch", fetchMock);
    trackLiveCardsEvent({ type: "table_copy", surface: "kpi", thread_id: "t1" });
    trackLiveCardsEvent({ type: "collapsible_open", surface: "kpi", thread_id: "t1" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(pendingLiveCardsEvents()).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(9000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/api\/live-cards\/events$/);
    const body = JSON.parse(String(init.body));
    expect(body.events.map((event: { type: string }) => event.type)).toEqual(["table_copy", "collapsible_open"]);
    expect(Object.keys(body.events[0]).sort()).toEqual(["at", "surface", "thread_id", "type"]);
    flushLiveCardsEvents();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
