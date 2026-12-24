import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { AssistantRuntimeProvider, MessagePrimitive, ThreadPrimitive, useExternalStoreRuntime, type ThreadMessageLike } from "@assistant-ui/react";
import { SummarizedProcessPart } from "./AssistantProcessSummary";
import { PortalI18nProvider } from "./i18n";
import { StoppedAnswerNotice, useContinueAnswerRequest } from "./StoppedAnswerNotice";

beforeAll(() => {
  HTMLElement.prototype.scrollIntoView = () => {};
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
afterEach(cleanup);

const T = Date.parse("2026-12-24T01:00:00Z");
const Composer = ({ onContinue }: { onContinue: () => void }) => {
  useContinueAnswerRequest(onContinue);
  return null;
};
const Message = () => (
  <MessagePrimitive.Root>
    <MessagePrimitive.Parts components={{ Text: () => null, data: { Fallback: SummarizedProcessPart as never } }} />
    <StoppedAnswerNotice />
  </MessagePrimitive.Root>
);
function Harness({ text, followUp, onContinue }: { text: string; followUp?: boolean; onContinue(): void }) {
  const messages = [
    { id: "u", role: "user", content: [{ type: "text", text: "q" }], createdAt: new Date(T) },
    {
      id: "a", role: "assistant", createdAt: new Date(T + 90_000), status: { type: "incomplete", reason: "cancelled" },
      content: [
        { type: "data", name: "codex_commentary", data: { entries: [{ id: "c", text: "先看 `cell_id`", lines: [], last_event_at: T + 5_000 }] } },
        { type: "text", text }
      ],
      metadata: { custom: { stopped: true } }
    },
    ...(followUp ? [{ id: "u2", role: "user", content: [{ type: "text", text: "next" }], createdAt: new Date(T + 99_000) }] : [])
  ] as ThreadMessageLike[];
  const runtime = useExternalStoreRuntime<ThreadMessageLike>({ messages, isRunning: false, convertMessage: (message) => message, onNew: async () => undefined });
  return (
    <PortalI18nProvider defaultLocale="zh-CN" languageSwitcherEnabled={false}>
      <Composer onContinue={onContinue} />
      <Composer onContinue={onContinue} />
      <AssistantRuntimeProvider runtime={runtime}>
        <ThreadPrimitive.Messages components={{ UserMessage: () => null, AssistantMessage: Message }} />
      </AssistantRuntimeProvider>
    </PortalI18nProvider>
  );
}

it("shows a stopped answer as stopped, with its whole time, and continues it once", () => {
  const onContinue = vi.fn();
  const { container } = render(<Harness text="Response stopped." onContinue={onContinue} />);
  expect(container.querySelector(".assistant-process-summary.is-stopped")?.textContent).toContain("已停止 · 用时 1 分 30 秒");
  expect(container.textContent).not.toContain("已完成");
  expect(screen.getByText("回答已停止。")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "继续回答" }));
  expect(onContinue).toHaveBeenCalledTimes(1);
});

it("says a partial answer is unfinished and offers to continue only the latest answer", () => {
  render(<Harness text="写到一半" followUp onContinue={() => undefined} />);
  expect(screen.getByText("回答未完成，已保留停止前的内容。")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "继续回答" })).toBeNull();
});
