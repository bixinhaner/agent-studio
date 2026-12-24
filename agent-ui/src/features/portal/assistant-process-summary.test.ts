import { describe, expect, it } from "vitest";
import { processStepKey, summarizeAssistantProcess } from "./assistant-process-summary";

describe("summarizeAssistantProcess", () => {
  it("merges start/finish pairs and counts by category", () => {
    const rows = [];
    for (let index = 0; index < 9; index += 1) {
      rows.push({ id: `r${index}a`, kind: "process", title: "Running workspace operation" });
      rows.push({ id: `r${index}b`, kind: "process", title: "Workspace operation completed" });
    }
    const summary = summarizeAssistantProcess([
      { type: "data", name: "codex_instruction_reads", data: { reads: [{ id: "a", name: "dingtalk-chat", kind: "skill" }] } },
      { type: "data", name: "codex_trace_batch", data: { rows } },
      { type: "text", text: "4 张图片均已成功发送给贵亚。" }
    ]);
    expect(summary.steps.length).toBe(9);
    expect(summary.counts.command).toBe(9);
    expect(summary.steps.every((step) => step.status === "done")).toBe(true);
    expect(summary.skills).toEqual([{ id: "a", name: "dingtalk-chat", kind: "skill" }]);
  });

  it("pairs web searches, keeps the query as subject and counts sources and duration", () => {
    const summary = summarizeAssistantProcess([
      { type: "data", name: "codex_process", data: { kind: "process", title: "Searching the web", at: "2026-09-28T01:00:00Z" } },
      { type: "data", name: "codex_process", data: { kind: "process", title: "Search completed", detail: "平平 福双 大熊猫 出生 ...", at: "2026-09-28T01:00:04Z" } },
      { type: "data", name: "codex_process", data: { kind: "process", title: "Searching the web", at: "2026-09-28T01:00:05Z" } },
      { type: "data", name: "codex_process", data: { kind: "process", title: "Search completed", detail: "大熊猫 平平 母亲", at: "2026-09-28T01:00:12Z" } },
      { type: "source", url: "https://a.example" },
      { type: "source", url: "https://b.example" },
      { type: "source", url: "https://a.example" }
    ]);
    expect(summary.steps.length).toBe(2);
    expect(summary.counts.search).toBe(2);
    expect(summary.steps[0].subject).toBe("平平 福双 大熊猫 出生");
    expect(summary.sourceCount).toBe(2);
    expect(summary.durationMs).toBe(12_000);
  });

  it("keeps an unfinished step running while the run is live", () => {
    const content = [
      { type: "data", name: "codex_commentary", data: { status: "streaming", entries: [{ id: "e1", lines: ["先查出生信息", "再梳理时间线"], status: "streaming" }] } },
      { type: "data", name: "codex_process", data: { kind: "process", title: "Searching the web" } }
    ];
    const live = summarizeAssistantProcess(content, { running: true });
    expect(live.thinking).toBe(true);
    expect(live.thoughts).toEqual(["先查出生信息", "再梳理时间线"]);
    expect(live.steps[0].status).toBe("running");
    expect(summarizeAssistantProcess(content).steps[0].status).toBe("done");
  });

  it("hides bookkeeping rows and keeps errors", () => {
    const summary = summarizeAssistantProcess([
      { type: "data", name: "codex_process", data: { kind: "process", title: "Analyzing context" } },
      { type: "data", name: "codex_process", data: { kind: "process", title: "Response completed" } },
      { type: "data", name: "codex_process", data: { kind: "error", title: "Needs attention", detail: "boom" } }
    ]);
    expect(summary.steps.map((step) => step.status)).toEqual(["error"]);
    expect(summary.hasError).toBe(true);
  });

  it("returns no process for plain text answers", () => {
    expect(summarizeAssistantProcess([{ type: "text", text: "hello" }]).hasProcess).toBe(false);
  });

  it("normalizes generic running/completed wording", () => {
    expect(processStepKey("Running workspace operation")).toBe(processStepKey("Workspace operation completed"));
    expect(processStepKey("正在发送图片")).toBe(processStepKey("发送图片完成"));
  });

  describe("phases", () => {
    const commentary = (...entries: Array<[string, number?]>) => ({
      type: "data", name: "codex_commentary",
      data: { entries: entries.map(([text, at], index) => ({ id: `c${index}`, text, lines: [text], last_event_at: at, status: "completed" })) }
    });
    const T = Date.parse("2026-12-24T01:00:00Z");
    const row = (id: string, title: string, seconds: number, detail?: string) => ({ id, kind: "process", title, detail, at: new Date(T + seconds * 1000).toISOString() });
    const local = (id: string, op: string, seconds?: number, result: unknown = { ok: true, device_name: "PC" }, extra = {}) => ({
      type: "tool-call", toolCallId: id, toolName: `local_computer.local_${op}`, args: {}, result,
      ...(seconds === undefined ? {} : { started_at: T + seconds * 1000 }), ...extra
    });

    it("puts cloud and local steps under the update they followed", () => {
      const summary = summarizeAssistantProcess([
        commentary(["先核对字段", T + 1000], ["再去重", T + 10_000]),
        { type: "data", name: "codex_trace_batch", data: { rows: [
          row("a-w", "Running workspace operation", 0), row("a-c", "Workspace operation completed", 0.5),
          row("b-w", "Running workspace operation", 2), row("b-c", "Workspace operation completed", 3)
        ] } },
        local("l1", "exec", 4, undefined, { result: { ok: true, device_name: "PC" }, purpose: "查询发货记录" }),
        local("l2", "read", 12)
      ]);
      expect(summary.phases.map((phase) => [phase.text, phase.steps.map((step) => step.category)])).toEqual([
        [undefined, ["command"]],
        ["先核对字段", ["command", "command"]],
        ["再去重", ["local-read"]]
      ]);
      expect(summary.phases[1].steps[1].subject).toBe("查询发货记录");
      expect(summary.devices).toEqual(["PC"]);
      expect(summary.counts).toEqual({ command: 3, "local-read": 1 });
    });

    it("places older local operations by their trace rows without counting them twice", () => {
      const summary = summarizeAssistantProcess([
        commentary(["第一步", T], ["第二步", T + 5000]),
        { type: "data", name: "codex_trace_batch", data: { rows: [
          row("l1-tool", "Using Tool", 6, "server: local_computer\ntool: local_exec"),
          row("l1-tool", "Tool step completed", 7, "server: local_computer\ntool: local_exec")
        ] } },
        local("l1", "exec")
      ]);
      expect(summary.steps).toHaveLength(1);
      expect(summary.phases[1].steps.map((step) => step.id)).toEqual(["l1"]);
    });

    it("keeps every update and lists steps of unknown time last", () => {
      const summary = summarizeAssistantProcess([commentary(["一", T], ["二", T + 1]), local("l1", "exec"), local("l2", "exec")]);
      expect(summary.phases.map((phase) => [phase.text, phase.steps.length])).toEqual([["一", 0], ["二", 0], [undefined, 2]]);
      expect(summary.thoughts).toEqual(["一", "二"]);
    });

    it("tracks running, waiting and failed local operations and hides result checks", () => {
      const parts = [
        commentary(["一", T]),
        local("l1", "exec", 1, { ok: false, error: "E" }),
        local("l2", "request_result", 2),
        { ...local("l3", "exec", 3), result: undefined }
      ];
      expect(summarizeAssistantProcess(parts, { running: true }).steps.map((step) => step.status)).toEqual(["error", "running"]);
      expect(summarizeAssistantProcess(parts).steps.map((step) => step.status)).toEqual(["error", "done"]);
      const waiting = [commentary(["一", T]), local("l1", "exec", 1, { ok: false, pending: true })];
      expect(summarizeAssistantProcess(waiting, { running: true }).steps[0].status).toBe("running");
    });

    it("pairs overlapping steps and stops a lost one once the assistant moves on", () => {
      const rows = [
        row("a", "Searching the web", 1), row("b", "Searching the web", 1.1),
        row("a", "Search completed", 2, "甲"), row("b", "Search completed", 3, "乙"),
        row("c", "Running workspace operation", 4)
      ];
      const trace = { type: "data", name: "codex_trace_batch", data: { rows } };
      const live = summarizeAssistantProcess([commentary(["一", T]), trace], { running: true });
      expect(live.steps.map((step) => step.status)).toEqual(["done", "done", "running"]);
      const moved = summarizeAssistantProcess([commentary(["一", T], ["二", T + 9000]), trace], { running: true });
      expect(moved.steps.every((step) => step.status === "done")).toBe(true);
    });

    it("counts a live step once although its arguments are logged too, and orders by the exact time", () => {
      const summary = summarizeAssistantProcess([
        commentary(["一", T], ["二", T + 5000]),
        { type: "data", name: "codex_trace_batch", data: { rows: [
          { id: "1", kind: "process", title: "Running workspace operation", at: "2026年12月24日 09:00", at_ms: T + 6000 },
          { id: "2", kind: "tool", title: "Tool · command_execution", detail: "{}" },
          { id: "3", kind: "process", title: "Workspace operation completed", at: "2026年12月24日 09:00", at_ms: T + 7000 }
        ] } }
      ]);
      expect(summary.phases.map((phase) => phase.steps.length)).toEqual([0, 1]);
    });
  });
});
