import { useCallback, useMemo, useState, type PropsWithChildren } from "react";
import { flushSync } from "react-dom";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import "fake-indexeddb/auto";
import {
  AssistantRuntimeProvider, ComposerPrimitive, RuntimeAdapterProvider,
  unstable_useRemoteThreadListRuntime, useAui, useAuiState, useLocalRuntime,
  type AssistantRuntime, type AttachmentAdapter, type ChatModelAdapter
} from "@assistant-ui/react";
import { InlineAttachmentComposer } from "./InlineAttachmentComposer";
import { makeAttachmentDraft, readAttachmentDraft, writeAttachmentDraft } from "./inline-attachments";
import { usePortalComposerDraftPersistence, usePortalComposerWorkflowController } from "./composer-workflow";
import { PortalI18nProvider } from "./i18n";
import { ActiveThreadIdentityBridge, ActiveThreadIdentityGate, isActiveThreadIdentitySettled, isRuntimeThreadOpen } from "./PortalRuntimeAdapter";
import { DraftTaskIdsContext, TaskDraftMark, useDraftTaskIds } from "./task-drafts";
import { switchToExistingWorkspaceTask, type ExistingTaskSwitchGate } from "./workspace-task-navigation";
import type { ThreadIdentity } from "./portal-types";

beforeAll(() => {
  Object.defineProperty(window, "matchMedia", { configurable: true, value: vi.fn(() => ({
    matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}
  })) });
});
let user = "";
beforeEach(() => { user = `user-${Math.random().toString(36).slice(2)}`; });
// Switching resolves only after React has rendered the next task, which act() would hold back.
beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false; });
afterEach(() => { cleanup(); window.localStorage.clear(); });

const TASKS = ["task-a", "task-b", "task-c"];
const model: ChatModelAdapter = { async *run() {} };
const files: AttachmentAdapter = {
  accept: "*",
  async *add() {},
  async send(attachment) { return { ...attachment, status: { type: "complete" }, content: [] }; },
  async remove() {}
};
const adapter: Parameters<typeof unstable_useRemoteThreadListRuntime>[0]["adapter"] = {
  async list() { return { threads: TASKS.map(remoteId => ({ status: "regular" as const, remoteId, externalId: undefined, title: remoteId })) }; },
  async initialize(localId) { return { remoteId: `created-${localId}`, externalId: localId }; },
  async rename() {}, async archive() {}, async unarchive() {}, async delete() {},
  async fetch(remoteId) { return { status: "regular" as const, remoteId, title: remoteId }; },
  async generateTitle() { throw new Error("not used"); },
  unstable_Provider: ({ children }: PropsWithChildren) => <RuntimeAdapterProvider adapters={{ attachments: files }}>{children}</RuntimeAdapterProvider>
};

const attachmentText = (id: string, prose: string) => `${prose}[${id}.png](attachment:${id})`;
const saveDraft = (task: string, id: string, prose: string) => writeAttachmentDraft(`${user}:${task}`, makeAttachmentDraft(attachmentText(id, prose), [{
  id, name: `${id}.png`, type: "document", contentType: "image/png", content: [{ type: "text", text: id }], status: { type: "complete" }
}]));
const savedDraft = async (task: string) => {
  const draft = await readAttachmentDraft(`${user}:${task}`);
  return { text: draft?.text ?? "", files: (draft?.attachments ?? []).map(item => item.id) };
};

function Body({ workflow }: { workflow: ReturnType<typeof usePortalComposerWorkflowController>["contextValue"] }) {
  const aui = useAui();
  const runtimeThreadId = useAuiState(s => s.threadListItem.id);
  const text = useAuiState(s => s.composer.text);
  const attachments = useAuiState(s => s.composer.attachments);
  const restoreText = useCallback((value: string) => aui.composer().setText(value), [aui]);
  usePortalComposerDraftPersistence({ text, threadId: workflow.threadId, runtimeThreadId,
    readDraft: workflow.readDraft, writeDraft: workflow.writeDraft, restoreText });
  return <ComposerPrimitive.Root>
    <InlineAttachmentComposer key={runtimeThreadId} draftKey={`${user}:${workflow.threadId}`} threadId={workflow.threadId} />
    <output data-testid="state">{JSON.stringify({ task: workflow.threadId, text, files: attachments.map(a => a.id) })}</output>
  </ComposerPrimitive.Root>;
}

let runtime: AssistantRuntime;
let open: (task: string) => Promise<boolean>;

/** The shell's switching: unmount, switch the runtime, remount; the page learns the task afterwards. */
function Shell({ gated }: { gated: boolean }) {
  const [identity, setIdentity] = useState<ThreadIdentity>({});
  const [pending, setPending] = useState(false);
  const [gate] = useState<ExistingTaskSwitchGate>({ current: 0 });
  // The real page is heavy: it learned the new task about 25 ms after the composer was back.
  const onChange = useCallback((next: ThreadIdentity) => { setTimeout(() => setIdentity(old =>
    old.localId === next.localId && old.remoteId === next.remoteId ? old : next), 30); }, []);
  const workflow = usePortalComposerWorkflowController({
    userId: user, activeThreadId: identity.remoteId || "__new_task__",
    onSteer: async () => { throw new Error("not used"); }
  });
  runtime = unstable_useRemoteThreadListRuntime({ adapter, runtimeHook: () => useLocalRuntime(model) });
  open = useCallback((task: string) => switchToExistingWorkspaceTask(gate, {
    isActive: isRuntimeThreadOpen(runtime, task),
    unmountThreadView: () => flushSync(() => setPending(true)),
    switchToThread: () => runtime.threads.switchToThread(task),
    // At once: the displayed state has not caught up with the runtime yet, as on a busy computer.
    remountThreadView: () => flushSync(() => setPending(false)),
    reportError: error => { throw error; }
  }), [gate]);
  const body = <Body key={identity.localId || identity.remoteId || "empty"} workflow={workflow.contextValue} />;
  const drafts = useDraftTaskIds(user);
  return <PortalI18nProvider defaultLocale="zh-CN" languageSwitcherEnabled={false}>
    <DraftTaskIdsContext.Provider value={drafts}>
      <ul>{TASKS.map(task => <li key={task} data-testid={`row-${task}`}>{task}<TaskDraftMark taskId={task} /></li>)}</ul>
    </DraftTaskIdsContext.Provider>
    <AssistantRuntimeProvider runtime={runtime}>
      <ActiveThreadIdentityBridge onChange={onChange} />
      {pending ? <p>loading</p> : gated
        ? <ActiveThreadIdentityGate identity={identity} onChange={onChange} fallback={<p>loading</p>}>{body}</ActiveThreadIdentityGate>
        : body}
    </AssistantRuntimeProvider>
  </PortalI18nProvider>;
}
const composer = () => JSON.parse(screen.getByTestId("state").textContent!) as { task: string; text: string; files: string[] };
async function settle(task: string) {
  await waitFor(() => {
    expect(composer().task).toBe(task);
    expect(document.querySelector('[data-draft-ready="true"]')).not.toBeNull();
  });
  // Longer than both save timers.
  await new Promise(resolve => setTimeout(resolve, 450));
}
async function start(gated = true) {
  render(<Shell gated={gated} />);
  await waitFor(() => expect(runtime.threads.getState().threadIds).toHaveLength(TASKS.length));
}

describe("composer drafts when switching tasks", { timeout: 20_000 }, () => {
  it("keeps a draft in its own task and brings it back", async () => {
    await saveDraft("task-a", "pic-a", "text A ");
    await start();
    await open("task-a"); await settle("task-a");
    expect(composer()).toEqual({ task: "task-a", text: attachmentText("pic-a", "text A "), files: ["pic-a"] });
    await open("task-b"); await settle("task-b");
    expect(composer()).toEqual({ task: "task-b", text: "", files: [] });
    expect(await savedDraft("task-b")).toEqual({ text: "", files: [] });
    await open("task-a"); await settle("task-a");
    expect(composer()).toEqual({ task: "task-a", text: attachmentText("pic-a", "text A "), files: ["pic-a"] });
  });

  it("does not replace the draft the opened task already has", async () => {
    await saveDraft("task-a", "pic-a", "text A ");
    await saveDraft("task-b", "pic-b", "text B ");
    await start();
    await open("task-a"); await settle("task-a");
    await open("task-b"); await settle("task-b");
    expect(composer()).toEqual({ task: "task-b", text: attachmentText("pic-b", "text B "), files: ["pic-b"] });
    expect(await savedDraft("task-a")).toEqual({ text: attachmentText("pic-a", "text A "), files: ["pic-a"] });
    expect(await savedDraft("task-b")).toEqual({ text: attachmentText("pic-b", "text B "), files: ["pic-b"] });
  });

  it("keeps every draft when switching back and forth without waiting", async () => {
    await saveDraft("task-a", "pic-a", "text A ");
    await saveDraft("task-b", "pic-b", "text B ");
    await start();
    for (const wait of [0, 1, 3, 8, 15, 30]) {
      for (const task of ["task-a", "task-c", "task-b", "task-a", "task-b", "task-c"]) {
        void open(task); await new Promise(resolve => setTimeout(resolve, wait));
      }
    }
    await settle("task-c");
    expect(composer()).toEqual({ task: "task-c", text: "", files: [] });
    await open("task-a"); await settle("task-a");
    expect(composer()).toEqual({ task: "task-a", text: attachmentText("pic-a", "text A "), files: ["pic-a"] });
    await open("task-b"); await settle("task-b");
    expect(composer()).toEqual({ task: "task-b", text: attachmentText("pic-b", "text B "), files: ["pic-b"] });
    expect(await savedDraft("task-c")).toEqual({ text: "", files: [] });
  });

  it("marks tasks that hold a draft, and only those", async () => {
    await saveDraft("task-a", "pic-a", "text A ");
    await start();
    await waitFor(() => expect(screen.getByTestId("row-task-a").textContent).toBe("task-a草稿"));
    expect(screen.getByTestId("row-task-b").textContent).toBe("task-b");
    await open("task-b"); await settle("task-b");
    runtime.thread.composer.setText("typed in B");
    await waitFor(() => expect(screen.getByTestId("row-task-b").textContent).toBe("task-b草稿"));
    runtime.thread.composer.setText("");
    await waitFor(() => expect(screen.getByTestId("row-task-b").textContent).toBe("task-b"));
    expect(screen.getByTestId("row-task-a").textContent).toBe("task-a草稿");
  });
});

describe("isActiveThreadIdentitySettled", () => {
  it.each([
    ["the page still names the previous task", { localId: "l1", remoteId: "r1" }, { localId: "l2", remoteId: "r2" }, false],
    ["both name the same task", { localId: "l2", remoteId: "r2" }, { localId: "l2", remoteId: "r2" }, true],
    ["a new task got its id on the page first", { localId: "l3", remoteId: "r3" }, { localId: "l3" }, true],
    ["a new task has no id yet", {}, { localId: "l3" }, true],
    ["the page was cleared but an old task is open", {}, { localId: "l1", remoteId: "r1" }, false],
    ["a new task opened after an existing one", { localId: "l1", remoteId: "r1" }, { localId: "l3" }, false]
  ])("%s", (_name, page, current, expected) => expect(isActiveThreadIdentitySettled(page, current)).toBe(expected));
});
