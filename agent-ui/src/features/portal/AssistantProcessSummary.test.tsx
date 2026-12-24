import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { AssistantRuntimeProvider, MessagePrimitive, ThreadPrimitive, useExternalStoreRuntime, type ThreadMessageLike } from "@assistant-ui/react";

vi.mock("./api", () => ({ localBridgeApi: vi.fn(), fetchLocalBridgeDevices: vi.fn() }));

import { PortalI18nProvider } from "./i18n";
import { SummarizedProcessPart } from "./AssistantProcessSummary";
import { HiddenToolFallback } from "./AssistantRunningState";
import { LocalToolResults } from "./workbench/LocalToolResults";

beforeAll(() => {
  HTMLElement.prototype.scrollIntoView = () => {};
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

const T = Date.now() - 60_000;
const exec = (id: string, at: number, extra = {}) => ({
  type: "tool-call", toolCallId: id, toolName: "local_computer.local_exec", args: {}, argsText: "{}", started_at: T + at, result: { ok: true, device_name: "PC-1" }, ...extra
});
const thoughts = {
  type: "data", name: "codex_commentary",
  data: { entries: [
    { id: "a", text: "先核对字段", lines: [], last_event_at: T, status: "completed" },
    { id: "b", text: "再按流程去重", lines: [], last_event_at: T + 5000, status: "completed" }
  ] }
};

const Message = () => (
  <MessagePrimitive.Root>
    <MessagePrimitive.Parts components={{
      Text: () => <MessagePrimitive.If assistant><p>answer</p></MessagePrimitive.If>,
      tools: { Fallback: HiddenToolFallback },
      data: { Fallback: SummarizedProcessPart as never }
    }} />
    <LocalToolResults />
  </MessagePrimitive.Root>
);

function Harness({ content, running }: { content: unknown[]; running: boolean }) {
  const messages = [{ id: "m", role: "assistant", content, createdAt: new Date(T), status: running ? { type: "running" } : { type: "complete", reason: "stop" } }] as ThreadMessageLike[];
  const runtime = useExternalStoreRuntime<ThreadMessageLike>({ messages, isRunning: running, convertMessage: (message) => message, onNew: async () => undefined });
  return (
    <PortalI18nProvider defaultLocale="zh-CN" languageSwitcherEnabled={false}>
      <AssistantRuntimeProvider runtime={runtime}>
        <ThreadPrimitive.Messages components={{ Message }} />
      </AssistantRuntimeProvider>
    </PortalI18nProvider>
  );
}

it("shows every update with its merged steps and the current step last while running", () => {
  const { container } = render(<Harness running content={[thoughts, exec("1", 1000), exec("2", 2000), exec("3", 3000), exec("4", 6000, { result: undefined, purpose: "核对原始单号" })]} />);
  const order = container.textContent!;
  expect(order.indexOf("先核对字段")).toBeLessThan(order.indexOf("执行操作 3 次"));
  expect(order.indexOf("执行操作 3 次")).toBeLessThan(order.indexOf("再按流程去重"));
  expect(order.indexOf("再按流程去重")).toBeLessThan(order.indexOf("正在执行命令"));
  expect(screen.getByText("核对原始单号")).toBeTruthy();
  expect(screen.getAllByText("执行操作 3 次")).toHaveLength(1);
  expect(screen.queryAllByText("执行命令")).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "执行操作 3 次" }));
  expect(screen.getAllByText("执行命令")).toHaveLength(3);
});

it("folds a finished run into one line and keeps saved files outside it", () => {
  const write = exec("9", 7000, { toolName: "local_computer.local_write", result: { ok: true, path: "/w/结果.xlsx", device_name: "PC-1" } });
  render(<Harness running={false} content={[thoughts, exec("1", 1000), exec("2", 2000), write, { type: "text", text: "answer" }]} />);
  const toggle = screen.getByRole("button", { expanded: false });
  expect(toggle.textContent).toContain("执行操作 2 次");
  expect(toggle.textContent).toContain("在 PC-1 上操作");
  expect(screen.queryByText("先核对字段")).toBeNull();
  expect(screen.getByText("结果.xlsx")).toBeTruthy();
  fireEvent.click(toggle);
  expect(screen.getByText("先核对字段")).toBeTruthy();
  expect(screen.getByText("再按流程去重")).toBeTruthy();
});

it("still shows progress when a task has local operations but no updates", () => {
  const { container } = render(<Harness running content={[exec("1", 1000), exec("2", 2000)]} />);
  expect(container.querySelectorAll(".assistant-process-working")).toHaveLength(1);
  expect(screen.getByText("执行操作 2 次")).toBeTruthy();
});
