import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { AssistantRuntimeProvider, MessagePrimitive, ThreadPrimitive, useExternalStoreRuntime, type ThreadMessageLike } from "@assistant-ui/react";
import { PortalI18nProvider } from "./i18n";
import { AssistantMarkdownText } from "./AssistantMarkdown";
import { isCodeBlockFinished } from "./PortalCodeBlock";

afterEach(cleanup);
const Answer = () => <MessagePrimitive.Parts components={{ Text: AssistantMarkdownText }} />;
function Harness({ text }: { text: string }) {
  const messages = [{ id: "a", role: "assistant", content: [{ type: "text", text }] }] as ThreadMessageLike[];
  const runtime = useExternalStoreRuntime<ThreadMessageLike>({ messages, isRunning: false, convertMessage: (message) => message, onNew: async () => undefined });
  return <AssistantRuntimeProvider runtime={runtime}><ThreadPrimitive.Messages components={{ Message: Answer }} /></AssistantRuntimeProvider>;
}
const show = (language: string, code: string) =>
  render(
    <PortalI18nProvider defaultLocale="zh-CN" languageSwitcherEnabled={false}>
      <Harness text={`\`\`\`${language}\n${code}\n\`\`\``} />
    </PortalI18nProvider>
  );

it("highlights known languages without running the code's own markup", async () => {
  const { container } = show("python", "def f():\n    return '<img src=x onerror=alert(1)>'");
  await waitFor(() => expect(container.querySelector(".hljs-keyword")?.textContent).toBe("def"));
  expect(container.querySelector("img")).toBeNull();
  expect(container.querySelector("code")?.textContent).toBe("def f():\n    return '<img src=x onerror=alert(1)>'");
});

it("names blocks without a language and toggles line wrap", () => {
  const { container } = show("", "plain");
  expect(screen.getByText("代码")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "自动换行" }));
  expect(container.querySelector(".portal-code-block.is-wrapped")).toBeTruthy();
  cleanup();
  show("text", "plain");
  expect(screen.getByText("文本")).toBeTruthy();
});

it("knows when a streamed block is closed", () => {
  const code = "flowchart LR\nA-->B\n";
  expect(isCodeBlockFinished("```mermaid\nflowchart LR\nA-->B", code)).toBe(false);
  expect(isCodeBlockFinished("```mermaid\nflowchart LR\nA-->B\n``", code)).toBe(false);
  expect(isCodeBlockFinished("```mermaid\nflowchart LR\nA-->B\n```\n后文", code)).toBe(true);
});
