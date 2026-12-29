import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode
} from "react";
import {
  AlertCircleIcon,
  CheckCircle2Icon,
  CircleXIcon,
  GripVerticalIcon,
  Loader2Icon,
  PencilIcon,
  PlayIcon,
  RotateCcwIcon,
  Trash2Icon,
  Undo2Icon,
  XIcon
} from "lucide-react";

import {
  PORTAL_COMPOSER_MAX_QUEUE_ITEMS,
  createPortalQueueItem,
  loadPortalComposerStoredState,
  savePortalComposerStoredState,
  type PortalComposerStoredState,
  type PortalQueueItem,
  type PortalQueuePauseReason
} from "./composer-workflow-state";
import { usePortalI18n } from "./i18n";
import { inlineReferencePlainText } from "./inline-references";
import type { CreateAttachment } from "@assistant-ui/react";
import { InlineMessageReferences } from "./InlineMessageReferences";
import type { InlineAttachment } from "./inline-attachments";
import { joinMessageFiles, splitMessageFiles, withAttachmentReferences } from "./message-file-blocks";
import { takeTextKeptForReload } from "../../lib/build-version-refresh";

type QueueState = Pick<PortalComposerStoredState, "queue" | "pausedReason">;

type RemovedQueueItem = {
  item: PortalQueueItem;
  index: number;
};

export type PortalSteerEventStatus = "pending" | "accepted" | "failed";

export type PortalSteerEvent = {
  id: string;
  threadId: string;
  sessionId?: string;
  sourceUserMessageId?: string;
  turnId?: string;
  message: string;
  /** Set when the steer answers an "ask while working" question card. */
  userInputRequestId?: string;
  status: PortalSteerEventStatus;
  errorCode?: string;
  resolvedAt?: string;
  createdAt: string;
  updatedAt: string;
};

export type PortalSteerOptions = {
  userInputRequestId?: string;
};

export type PortalComposerWorkflowContextValue = {
  userId: string;
  threadId: string;
  queue: PortalQueueItem[];
  pausedReason: PortalQueuePauseReason;
  isSteering: boolean;
  steerEvents: PortalSteerEvent[];
  enqueue(text: string): PortalQueueItem;
  updateItem(itemId: string, text: string): void;
  removeItem(itemId: string): RemovedQueueItem | null;
  restoreItem(removed: RemovedQueueItem): void;
  moveItem(itemId: string, direction: -1 | 1): void;
  reorderItem(itemId: string, beforeItemId: string): void;
  retryItem(itemId: string): void;
  beginDispatch(itemId: string): void;
  markOrphanedDispatch(itemId: string): void;
  steer(text: string, queuedItemId?: string, options?: PortalSteerOptions): Promise<PortalSteerEvent>;
  retrySteer(eventId: string): Promise<PortalSteerEvent>;
  resumeQueue(): void;
  clearPause(): void;
  readDraft(): string;
  writeDraft(text: string): void;
};

const EMPTY_CONTEXT: PortalComposerWorkflowContextValue = {
  userId: "",
  threadId: "",
  queue: [],
  pausedReason: null,
  isSteering: false,
  steerEvents: [],
  enqueue: (text) => createPortalQueueItem(text),
  updateItem: () => undefined,
  removeItem: () => null,
  restoreItem: () => undefined,
  moveItem: () => undefined,
  reorderItem: () => undefined,
  retryItem: () => undefined,
  beginDispatch: () => undefined,
  markOrphanedDispatch: () => undefined,
  steer: async () => {
    throw new Error("missing_thread");
  },
  retrySteer: async () => {
    throw new Error("missing_steer_event");
  },
  resumeQueue: () => undefined,
  clearPause: () => undefined,
  readDraft: () => "",
  writeDraft: () => undefined
};

export const PortalComposerWorkflowContext = createContext<PortalComposerWorkflowContextValue>(EMPTY_CONTEXT);

function browserStorage(): Storage | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

function queueStateFromStored(state: PortalComposerStoredState): QueueState {
  return {
    queue: state.queue,
    pausedReason: state.pausedReason
  };
}

function createSteerEventId(): string {
  const suffix = typeof globalThis.crypto?.randomUUID === "function"
    ? globalThis.crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `portal-steer-${suffix}`;
}

function mergeSteerEvents(
  current: PortalSteerEvent[],
  incoming: PortalSteerEvent[]
): PortalSteerEvent[] {
  const byId = new Map(current.map((event) => [event.id, event]));
  for (const event of incoming) {
    const existing = byId.get(event.id);
    if (!existing || event.updatedAt >= existing.updatedAt || existing.status === "pending") {
      byId.set(event.id, event);
    }
  }
  return [...byId.values()].sort((left, right) =>
    left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id)
  );
}

export function usePortalComposerWorkflowController(input: {
  userId: string;
  activeThreadId: string;
  onSteer(text: string, clientSteerId: string, options?: PortalSteerOptions): Promise<PortalSteerEvent>;
  loadSteerEvents?(threadId: string): Promise<PortalSteerEvent[]>;
  getSteerSourceUserMessageId?(): string | undefined;
}) {
  const { userId, activeThreadId, onSteer, loadSteerEvents, getSteerSourceUserMessageId } = input;
  const [states, setStates] = useState<Record<string, QueueState>>({});
  const statesRef = useRef(states);
  const [steeringThreadId, setSteeringThreadId] = useState("");
  const [steerEventsByThread, setSteerEventsByThread] = useState<Record<string, PortalSteerEvent[]>>({});
  const steerEventsRef = useRef(steerEventsByThread);
  const steerRequestsRef = useRef(new Map<string, Promise<PortalSteerEvent>>());
  statesRef.current = states;
  steerEventsRef.current = steerEventsByThread;

  const readStored = useCallback(
    (threadId: string, recoverSending = true) =>
      loadPortalComposerStoredState(browserStorage(), userId, threadId, Date.now(), { recoverSending }),
    [userId]
  );

  const commit = useCallback(
    (threadId: string, next: QueueState) => {
      if (!userId.trim() || !threadId.trim()) return;
      const currentStored = readStored(threadId, false);
      savePortalComposerStoredState(browserStorage(), userId, threadId, {
        ...currentStored,
        queue: next.queue,
        pausedReason: next.pausedReason
      });
      statesRef.current = { ...statesRef.current, [threadId]: next };
      setStates(statesRef.current);
    },
    [readStored, userId]
  );

  const updateThread = useCallback(
    (threadId: string, updater: (state: QueueState) => QueueState) => {
      if (!threadId.trim()) return;
      const current = statesRef.current[threadId] ?? queueStateFromStored(readStored(threadId));
      commit(threadId, updater(current));
    },
    [commit, readStored]
  );

  useEffect(() => {
    statesRef.current = {};
    setStates({});
    setSteeringThreadId("");
    steerEventsRef.current = {};
    steerRequestsRef.current.clear();
    setSteerEventsByThread({});
  }, [userId]);

  useEffect(() => {
    if (!activeThreadId || statesRef.current[activeThreadId]) return;
    const next = queueStateFromStored(readStored(activeThreadId));
    statesRef.current = { ...statesRef.current, [activeThreadId]: next };
    setStates(statesRef.current);
  }, [activeThreadId, readStored]);

  useEffect(() => {
    if (!loadSteerEvents || !userId.trim() || !activeThreadId || activeThreadId === "__new_task__") {
      return undefined;
    }
    let cancelled = false;
    void loadSteerEvents(activeThreadId)
      .then((events) => {
        if (cancelled) return;
        setSteerEventsByThread((current) => {
          const next = {
            ...current,
            [activeThreadId]: mergeSteerEvents(current[activeThreadId] ?? [], events)
          };
          steerEventsRef.current = next;
          return next;
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [activeThreadId, loadSteerEvents, userId]);

  /** Directions the server reports for a thread, e.g. sent from another device or tab. */
  const mergeServerSteerEvents = useCallback((threadId: string, events: PortalSteerEvent[]) => {
    if (!threadId || events.length === 0) return;
    setSteerEventsByThread((current) => {
      const next = { ...current, [threadId]: mergeSteerEvents(current[threadId] ?? [], events) };
      steerEventsRef.current = next;
      return next;
    });
  }, []);

  const activeState = useMemo(
    () => states[activeThreadId] ?? queueStateFromStored(readStored(activeThreadId)),
    [activeThreadId, readStored, states]
  );

  const enqueue = useCallback(
    (text: string) => {
      const item = createPortalQueueItem(text);
      updateThread(activeThreadId, (state) => {
        if (state.queue.length >= PORTAL_COMPOSER_MAX_QUEUE_ITEMS) {
          throw new Error("queue_limit_reached");
        }
        return { ...state, queue: [...state.queue, item] };
      });
      return item;
    },
    [activeThreadId, updateThread]
  );

  const updateItem = useCallback(
    (itemId: string, text: string) => {
      const nextText = text.trim();
      if (!nextText) return;
      updateThread(activeThreadId, (state) => ({
        ...state,
        queue: state.queue.map((item) => (item.id === itemId ? { ...item, text: nextText } : item))
      }));
    },
    [activeThreadId, updateThread]
  );

  const removeItemFromThread = useCallback(
    (threadId: string, itemId: string): RemovedQueueItem | null => {
      const state = statesRef.current[threadId] ?? queueStateFromStored(readStored(threadId));
      const index = state.queue.findIndex((item) => item.id === itemId);
      if (index < 0) return null;
      const item = state.queue[index];
      const queue = state.queue.filter((candidate) => candidate.id !== itemId);
      commit(threadId, {
        ...state,
        queue,
        pausedReason:
          state.pausedReason === "failed" && !queue.some((candidate) => candidate.status === "failed")
            ? null
            : state.pausedReason
      });
      return { item, index };
    },
    [commit, readStored]
  );

  const removeItem = useCallback(
    (itemId: string): RemovedQueueItem | null => removeItemFromThread(activeThreadId, itemId),
    [activeThreadId, removeItemFromThread]
  );

  const restoreItem = useCallback(
    (removed: RemovedQueueItem) => {
      updateThread(activeThreadId, (state) => {
        const queue = [...state.queue];
        queue.splice(Math.min(removed.index, queue.length), 0, { ...removed.item, status: "queued" });
        return { ...state, queue };
      });
    },
    [activeThreadId, updateThread]
  );

  const moveItem = useCallback(
    (itemId: string, direction: -1 | 1) => {
      updateThread(activeThreadId, (state) => {
        const index = state.queue.findIndex((item) => item.id === itemId);
        const target = index + direction;
        if (index < 0 || target < 0 || target >= state.queue.length) return state;
        const queue = [...state.queue];
        const [item] = queue.splice(index, 1);
        queue.splice(target, 0, item);
        return { ...state, queue };
      });
    },
    [activeThreadId, updateThread]
  );

  const reorderItem = useCallback(
    (itemId: string, beforeItemId: string) => {
      if (itemId === beforeItemId) return;
      updateThread(activeThreadId, (state) => {
        const sourceIndex = state.queue.findIndex((item) => item.id === itemId);
        const targetIndex = state.queue.findIndex((item) => item.id === beforeItemId);
        if (sourceIndex < 0 || targetIndex < 0) return state;
        const queue = [...state.queue];
        const [item] = queue.splice(sourceIndex, 1);
        queue.splice(sourceIndex < targetIndex ? targetIndex - 1 : targetIndex, 0, item);
        return { ...state, queue };
      });
    },
    [activeThreadId, updateThread]
  );

  const retryItem = useCallback(
    (itemId: string) => {
      updateThread(activeThreadId, (state) => ({
        queue: state.queue.map((item) => (item.id === itemId ? { ...item, status: "queued" } : item)),
        pausedReason: null
      }));
    },
    [activeThreadId, updateThread]
  );

  const beginDispatch = useCallback(
    (itemId: string) => {
      updateThread(activeThreadId, (state) => ({
        ...state,
        queue: state.queue.map((item) => (item.id === itemId ? { ...item, status: "sending" } : item))
      }));
    },
    [activeThreadId, updateThread]
  );

  const markOrphanedDispatch = useCallback(
    (itemId: string) => {
      updateThread(activeThreadId, (state) => ({
        queue: state.queue.map((item) => (item.id === itemId ? { ...item, status: "failed" } : item)),
        pausedReason: "failed"
      }));
    },
    [activeThreadId, updateThread]
  );

  const commitSteerEvent = useCallback((threadId: string, event: PortalSteerEvent) => {
    setSteerEventsByThread((current) => {
      const next = {
        ...current,
        [threadId]: mergeSteerEvents(
          (current[threadId] ?? []).filter((candidate) => candidate.id !== event.id),
          [event]
        )
      };
      steerEventsRef.current = next;
      return next;
    });
  }, []);

  const sendSteerEvent = useCallback(
    (event: PortalSteerEvent, queuedItemId?: string): Promise<PortalSteerEvent> => {
      const existingRequest = steerRequestsRef.current.get(event.id);
      if (existingRequest) return existingRequest;
      const threadId = event.threadId;
      const pending: PortalSteerEvent = {
        ...event,
        status: "pending",
        errorCode: undefined,
        resolvedAt: undefined,
        updatedAt: new Date().toISOString()
      };
      commitSteerEvent(threadId, pending);
      setSteeringThreadId(threadId);
      const request = (async () => {
        try {
          const accepted = pending.userInputRequestId
            ? await onSteer(pending.message, pending.id, { userInputRequestId: pending.userInputRequestId })
            : await onSteer(pending.message, pending.id);
          commitSteerEvent(threadId, accepted);
          if (queuedItemId) removeItemFromThread(threadId, queuedItemId);
          return accepted;
        } catch (error) {
          const now = new Date().toISOString();
          const failed: PortalSteerEvent = {
            ...pending,
            status: "failed",
            errorCode: error instanceof Error ? error.message : "steer_failed",
            resolvedAt: now,
            updatedAt: now
          };
          commitSteerEvent(threadId, failed);
          throw error;
        } finally {
          steerRequestsRef.current.delete(event.id);
          setSteeringThreadId((current) => (current === threadId ? "" : current));
        }
      })();
      steerRequestsRef.current.set(event.id, request);
      return request;
    },
    [commitSteerEvent, onSteer, removeItemFromThread]
  );

  const steer = useCallback(
    async (text: string, queuedItemId?: string, options?: PortalSteerOptions): Promise<PortalSteerEvent> => {
      const message = text.trim();
      if (!activeThreadId || activeThreadId === "__new_task__") throw new Error("missing_thread");
      if (!message) throw new Error("missing_steer_message");
      const now = new Date().toISOString();
      return sendSteerEvent({
        id: createSteerEventId(),
        threadId: activeThreadId,
        sourceUserMessageId: getSteerSourceUserMessageId?.(),
        message,
        ...(options?.userInputRequestId ? { userInputRequestId: options.userInputRequestId } : {}),
        status: "pending",
        createdAt: now,
        updatedAt: now
      }, queuedItemId);
    },
    [activeThreadId, getSteerSourceUserMessageId, sendSteerEvent]
  );

  const retrySteer = useCallback(
    async (eventId: string): Promise<PortalSteerEvent> => {
      const event = (steerEventsRef.current[activeThreadId] ?? []).find((candidate) => candidate.id === eventId);
      if (!event) throw new Error("missing_steer_event");
      return sendSteerEvent(event);
    },
    [activeThreadId, sendSteerEvent]
  );

  const resumeQueue = useCallback(() => {
    updateThread(activeThreadId, (state) => ({ ...state, pausedReason: null }));
  }, [activeThreadId, updateThread]);

  const clearPause = useCallback(() => {
    updateThread(activeThreadId, (state) => ({
      ...state,
      pausedReason: state.pausedReason === "interrupted" ? null : state.pausedReason
    }));
  }, [activeThreadId, updateThread]);

  const readDraft = useCallback(
    () => readStored(activeThreadId, false).draft,
    [activeThreadId, readStored]
  );

  const writeDraft = useCallback(
    (draft: string) => {
      if (!activeThreadId) return;
      const current = readStored(activeThreadId, false);
      savePortalComposerStoredState(browserStorage(), userId, activeThreadId, { ...current, draft });
    },
    [activeThreadId, readStored, userId]
  );

  const markRunCompleted = useCallback(
    (threadId: string) => {
      updateThread(threadId, (state) => ({
        queue: state.queue.filter((item) => item.status !== "sending"),
        pausedReason: state.pausedReason
      }));
    },
    [updateThread]
  );

  const markRunFailed = useCallback(
    (threadId: string) => {
      updateThread(threadId, (state) => ({
        queue: state.queue.map((item) => (item.status === "sending" ? { ...item, status: "failed" } : item)),
        pausedReason:
          state.pausedReason === "interrupted"
            ? "interrupted"
            : state.queue.length > 0
              ? "failed"
              : state.pausedReason
      }));
    },
    [updateThread]
  );

  /**
   * The server rejected a send because the previous response is still running. Put the
   * message back at the head of the queue so it is sent once that response finishes.
   */
  const requeueRejectedSend = useCallback(
    (threadId: string, text: string) => {
      updateThread(threadId, (state) => {
        const sending = state.queue.find((item) => item.status === "sending");
        if (sending) {
          return {
            ...state,
            queue: state.queue.map((item) => (item.id === sending.id ? { ...item, status: "queued" } : item))
          };
        }
        const message = text.trim();
        if (!message) return state;
        return { ...state, queue: [createPortalQueueItem(message), ...state.queue] };
      });
    },
    [updateThread]
  );

  const markInterrupted = useCallback(
    (threadId: string) => {
      updateThread(threadId, (state) => ({
        queue: state.queue.filter((item) => item.status !== "sending"),
        pausedReason: "interrupted"
      }));
    },
    [updateThread]
  );

  const contextValue = useMemo<PortalComposerWorkflowContextValue>(
    () => ({
      userId,
      threadId: activeThreadId,
      queue: activeState.queue,
      pausedReason: activeState.pausedReason,
      isSteering: steeringThreadId === activeThreadId,
      steerEvents: steerEventsByThread[activeThreadId] ?? [],
      enqueue,
      updateItem,
      removeItem,
      restoreItem,
      moveItem,
      reorderItem,
      retryItem,
      beginDispatch,
      markOrphanedDispatch,
      steer,
      retrySteer,
      resumeQueue,
      clearPause,
      readDraft,
      writeDraft
    }),
    [
      activeState.pausedReason,
      activeState.queue,
      activeThreadId,
      beginDispatch,
      clearPause,
      enqueue,
      markOrphanedDispatch,
      moveItem,
      readDraft,
      removeItem,
      reorderItem,
      restoreItem,
      resumeQueue,
      retryItem,
      retrySteer,
      steer,
      steerEventsByThread,
      steeringThreadId,
      updateItem,
      userId,
      writeDraft
    ]
  );

  return {
    contextValue,
    markRunCompleted,
    markRunFailed,
    markInterrupted,
    requeueRejectedSend,
    mergeServerSteerEvents
  };
}

export function PortalComposerWorkflowProvider(props: {
  value: PortalComposerWorkflowContextValue;
  children: ReactNode;
}) {
  return (
    <PortalComposerWorkflowContext.Provider value={props.value}>
      {props.children}
    </PortalComposerWorkflowContext.Provider>
  );
}

export function usePortalComposerWorkflow() {
  return useContext(PortalComposerWorkflowContext);
}

export function usePortalComposerDraftPersistence(input: {
  text: string;
  threadId: string;
  runtimeThreadId?: string;
  readDraft(): string;
  writeDraft(text: string): void;
  restoreText(text: string): void;
}) {
  const { text, threadId, runtimeThreadId, readDraft, writeDraft, restoreText } = input;
  const previousScope = useRef<{ runtimeThreadId?: string; threadId: string; writeDraft(text: string): void }>();
  const textByThreadRef = useRef<Record<string, string>>({});
  const persistTimerRef = useRef<number | null>(null);
  const hydrationRef = useRef<{ threadId: string; expected: string; pending: boolean }>({
    threadId: "",
    expected: "",
    pending: false
  });
  if (threadId) textByThreadRef.current[threadId] = text;

  const flush = useCallback(() => {
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
    const hydration = hydrationRef.current;
    // Left before the saved text reached the composer: the composer is still empty, the draft is not.
    const restoring = hydration.pending && hydration.threadId === threadId;
    writeDraft(restoring ? hydration.expected : textByThreadRef.current[threadId] ?? "");
  }, [threadId, writeDraft]);

  const clear = useCallback(() => {
    if (threadId) textByThreadRef.current[threadId] = "";
    hydrationRef.current.pending = false;
    writeDraft("");
  }, [threadId, writeDraft]);

  useEffect(() => {
    if (!threadId) return undefined;
    const previous = previousScope.current;
    // Uploading the first file creates a remote task without changing the local conversation.
    const promoted = runtimeThreadId && previous?.runtimeThreadId === runtimeThreadId && previous.threadId !== threadId;
    // Layout/provider remounts can outlive a local composer runtime. Its live text
    // is newer than storage, especially before the first remote draft is saved.
    const liveDraftOnMount = !previous && text !== "";
    const sameScope = previous?.threadId === threadId && previous.runtimeThreadId === runtimeThreadId;
    // A send interrupted by a version reload comes back here once, on the first composer mount.
    const keptForReload = previous ? "" : takeTextKeptForReload();
    const savedDraft = promoted || liveDraftOnMount || sameScope ? text : readDraft() || keptForReload;
    if (keptForReload && savedDraft === keptForReload) writeDraft(savedDraft);
    if (promoted) { previous.writeDraft(""); writeDraft(savedDraft); }
    else if (liveDraftOnMount) writeDraft(savedDraft);
    previousScope.current = { runtimeThreadId, threadId, writeDraft };
    hydrationRef.current = { threadId, expected: savedDraft, pending: text !== savedDraft };
    textByThreadRef.current[threadId] = savedDraft;
    if (text !== savedDraft) restoreText(savedDraft);
    return flush;
  }, [flush, readDraft, restoreText, runtimeThreadId, threadId, writeDraft]);

  useEffect(() => {
    if (!threadId) return;
    const hydration = hydrationRef.current;
    if (hydration.threadId === threadId && hydration.pending) {
      if (text === hydration.expected) hydration.pending = false;
      return;
    }
    if (persistTimerRef.current !== null) window.clearTimeout(persistTimerRef.current);
    persistTimerRef.current = window.setTimeout(flush, 180);
  }, [flush, text, threadId]);

  useEffect(() => {
    const handlePageHide = () => flush();
    const handleVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", handlePageHide);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("pagehide", handlePageHide);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [flush]);

  return { clearStoredDraft: clear, flushStoredDraft: flush };
}

export function usePortalQueueDispatcher(input: {
  workflow: PortalComposerWorkflowContextValue;
  threadRunning: boolean;
  blocked: boolean;
  getComposerText(): string;
  setComposerText(text: string): void;
  /** Restores a queued file; it is already uploaded, so this adds it as complete. */
  addAttachment(attachment: CreateAttachment): void;
  send(): void;
}) {
  const { workflow, threadRunning, blocked, getComposerText, setComposerText, addAttachment, send } = input;
  const dispatchLockRef = useRef("");
  const orphanTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (threadRunning) {
      if (orphanTimerRef.current !== null) {
        window.clearTimeout(orphanTimerRef.current);
        orphanTimerRef.current = null;
      }
      return;
    }
    const sendingItem = workflow.queue.find((item) => item.status === "sending");
    if (sendingItem) {
      if (orphanTimerRef.current === null) {
        orphanTimerRef.current = window.setTimeout(() => {
          orphanTimerRef.current = null;
          workflow.markOrphanedDispatch(sendingItem.id);
        }, 1200);
      }
      return;
    }
    dispatchLockRef.current = "";
    if (workflow.pausedReason || blocked) return;
    const nextItem = workflow.queue.find((item) => item.status === "queued");
    if (!nextItem) return;
    dispatchLockRef.current = nextItem.id;
    workflow.beginDispatch(nextItem.id);
    const preservedDraft = getComposerText();
    try {
      const { text, attachments } = splitMessageFiles(nextItem.text);
      setComposerText(withAttachmentReferences(text, attachments));
      for (const attachment of attachments) addAttachment(attachment);
      send();
      window.setTimeout(() => setComposerText(preservedDraft), 0);
    } catch {
      dispatchLockRef.current = "";
      workflow.markOrphanedDispatch(nextItem.id);
      setComposerText(preservedDraft);
    }
  }, [addAttachment, blocked, getComposerText, send, setComposerText, threadRunning, workflow]);

  useEffect(() => () => {
    if (orphanTimerRef.current !== null) window.clearTimeout(orphanTimerRef.current);
  }, []);
}

/** Queue rows are one line: files show by name where they were referenced. */
function queueItemLabel(message: string): string {
  const { text, attachments } = splitMessageFiles(message);
  return inlineReferencePlainText(withAttachmentReferences(text, attachments));
}

/** A steering message with its uploaded files as read-only chips. */
function MessageWithFilesText({ message, onPreview }: { message: string; onPreview?(attachment: InlineAttachment): void }) {
  const { text, attachments } = splitMessageFiles(message);
  if (attachments.length === 0) return <>{inlineReferencePlainText(message)}</>;
  const chips = attachments.map((attachment): InlineAttachment => ({
    id: attachment.id!,
    name: attachment.name,
    type: attachment.type ?? "document",
    contentType: attachment.contentType,
    content: attachment.content ?? [],
    status: { type: "complete" }
  } as InlineAttachment));
  return <InlineMessageReferences text={withAttachmentReferences(text, attachments)} attachments={chips} onPreview={onPreview} />;
}

export function PortalSteerEventList(props: {
  events?: PortalSteerEvent[];
  threadRunning: boolean;
  onEdit(message: string): void;
  onQueue(message: string): void;
  onPreviewFile?(attachment: InlineAttachment): void;
}) {
  const { t } = usePortalI18n();
  const workflow = usePortalComposerWorkflow();
  const events = props.events ?? workflow.steerEvents;
  if (events.length === 0) return null;

  return (
    <div className="portal-steer-event-list" aria-label={t("thread.steerEventsLabel")} aria-live="polite">
      {events.map((event) => {
        const pending = event.status === "pending";
        const accepted = event.status === "accepted";
        return (
          <article
            key={event.id}
            className={`portal-steer-event is-${event.status}`}
            role={event.status === "failed" ? "alert" : "status"}
          >
            <div className="portal-steer-event-label">{t("thread.steerLabel")}</div>
            <div className="portal-steer-event-message"><MessageWithFilesText message={event.message} onPreview={props.onPreviewFile} /></div>
            <div className="portal-steer-event-footer">
              <div className="portal-steer-event-status">
                {pending ? (
                  <Loader2Icon className="portal-steer-event-spinner" size={15} aria-hidden="true" />
                ) : accepted ? (
                  <CheckCircle2Icon size={15} aria-hidden="true" />
                ) : (
                  <CircleXIcon size={15} aria-hidden="true" />
                )}
                <span>
                  {pending
                    ? t("thread.steerApplying")
                    : accepted
                      ? t("thread.steerApplied")
                      : t("thread.steerCouldNotApply")}
                </span>
              </div>
              {event.status === "failed" ? (
                <div className="portal-steer-event-actions">
                  {props.threadRunning ? (
                    <button
                      type="button"
                      className="portal-steer-event-action is-primary"
                      disabled={workflow.isSteering}
                      onClick={() => void workflow.retrySteer(event.id).catch(() => undefined)}
                    >
                      <RotateCcwIcon size={14} aria-hidden="true" />
                      {t("thread.steerRetry")}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="portal-steer-event-action is-primary"
                      onClick={() => props.onQueue(event.message)}
                    >
                      {t("thread.steerQueueInstead")}
                    </button>
                  )}
                  <button
                    type="button"
                    className="portal-steer-event-action"
                    onClick={() => props.onEdit(event.message)}
                  >
                    <PencilIcon size={14} aria-hidden="true" />
                    {props.threadRunning ? t("thread.steerEditRetry") : t("thread.steerEdit")}
                  </button>
                </div>
              ) : null}
            </div>
          </article>
        );
      })}
    </div>
  );
}

export function PortalQueueTray(props: {
  threadRunning: boolean;
  onContinueAnswer(): void;
  onContinueQueue(): void;
}) {
  const { t } = usePortalI18n();
  const workflow = usePortalComposerWorkflow();
  const [editingId, setEditingId] = useState("");
  const [editingText, setEditingText] = useState("");
  const [draggingId, setDraggingId] = useState("");
  const [removed, setRemoved] = useState<RemovedQueueItem | null>(null);

  const removeItem = (itemId: string) => {
    const nextRemoved = workflow.removeItem(itemId);
    if (nextRemoved) setRemoved(nextRemoved);
  };

  const saveEdit = () => {
    if (!editingId || !editingText.trim()) return;
    // Only the text is editable; the item's files stay attached.
    const files = splitMessageFiles(workflow.queue.find((item) => item.id === editingId)?.text ?? "").attachments;
    workflow.updateItem(editingId, joinMessageFiles(editingText, files));
    setEditingId("");
    setEditingText("");
  };

  const handleMoveKey = (event: KeyboardEvent<HTMLButtonElement>, itemId: string) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    workflow.moveItem(itemId, event.key === "ArrowUp" ? -1 : 1);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>, beforeItemId: string) => {
    event.preventDefault();
    if (draggingId) workflow.reorderItem(draggingId, beforeItemId);
    setDraggingId("");
  };

  if (
    workflow.queue.length === 0 &&
    !workflow.pausedReason &&
    !removed
  ) {
    return null;
  }

  return (
    <div className="portal-composer-workflow" aria-live="polite">
      {workflow.pausedReason === "interrupted" ? (
        <div className="portal-composer-recovery" role="status">
          <div className="portal-composer-recovery-copy">
            <AlertCircleIcon size={16} aria-hidden="true" />
            <span>{t("thread.queueInterrupted", { count: workflow.queue.length })}</span>
          </div>
          <div className="portal-composer-recovery-actions">
            <button
              type="button"
              className="portal-queue-action"
              disabled={props.threadRunning}
              onClick={props.onContinueAnswer}
            >
              <PlayIcon size={14} aria-hidden="true" />
              {t("thread.continueAnswer")}
            </button>
            {workflow.queue.length > 0 ? (
              <button
                type="button"
                className="portal-queue-action is-primary"
                disabled={props.threadRunning}
                onClick={props.onContinueQueue}
              >
                {t("thread.continueQueue")}
              </button>
            ) : null}
          </div>
        </div>
      ) : workflow.pausedReason === "failed" ? (
        <div className="portal-composer-queue-alert" role="alert">
          <AlertCircleIcon size={15} aria-hidden="true" />
          <span>{t("thread.queuePausedAfterFailure")}</span>
        </div>
      ) : null}

      {workflow.queue.length > 0 ? (
        <div className="portal-queue-tray">
          <div className="portal-queue-tray-header">
            <strong>{t("thread.queueTitle", { count: workflow.queue.length })}</strong>
            <span>{t("thread.queueHelp")}</span>
          </div>
          <div className="portal-queue-list">
            {workflow.queue.map((item, index) => {
              const editing = editingId === item.id;
              const busy = item.status === "sending";
              return (
                <div
                  key={item.id}
                  className={`portal-queue-row is-${item.status}`}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => handleDrop(event, item.id)}
                >
                  <button
                    type="button"
                    className="portal-queue-drag"
                    draggable={!busy}
                    disabled={busy}
                    aria-label={t("thread.queueReorder", { index: index + 1 })}
                    title={t("thread.queueReorderHelp")}
                    onDragStart={() => setDraggingId(item.id)}
                    onDragEnd={() => setDraggingId("")}
                    onKeyDown={(event) => handleMoveKey(event, item.id)}
                  >
                    <GripVerticalIcon size={15} aria-hidden="true" />
                  </button>
                  <span className="portal-queue-index" aria-hidden="true">{index + 1}</span>
                  {editing ? (
                    <input
                      className="portal-queue-edit-input"
                      value={editingText}
                      autoFocus
                      onChange={(event) => setEditingText(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          event.stopPropagation();
                          saveEdit();
                        }
                        if (event.key === "Escape") {
                          event.preventDefault();
                          event.stopPropagation();
                          setEditingId("");
                        }
                      }}
                      aria-label={t("thread.queueEditLabel")}
                    />
                  ) : (
                    <span className="portal-queue-text">{queueItemLabel(item.text)}</span>
                  )}
                  <div className="portal-queue-row-actions">
                    {editing ? (
                      <>
                        <button type="button" className="portal-queue-icon-btn" onClick={saveEdit} aria-label={t("common.confirm")}>
                          <CheckCircle2Icon size={15} aria-hidden="true" />
                        </button>
                        <button type="button" className="portal-queue-icon-btn" onClick={() => setEditingId("")} aria-label={t("common.cancel")}>
                          <XIcon size={15} aria-hidden="true" />
                        </button>
                      </>
                    ) : item.status === "failed" ? (
                      <>
                        <button type="button" className="portal-queue-action" onClick={() => workflow.retryItem(item.id)}>
                          <RotateCcwIcon size={14} aria-hidden="true" />
                          {t("common.retry")}
                        </button>
                        <button
                          type="button"
                          className="portal-queue-icon-btn is-danger"
                          onClick={() => removeItem(item.id)}
                          aria-label={t("thread.queueDelete")}
                        >
                          <Trash2Icon size={14} aria-hidden="true" />
                        </button>
                      </>
                    ) : (
                      <>
                        {props.threadRunning ? (
                          <button
                            type="button"
                            className="portal-queue-action is-primary"
                            disabled={workflow.isSteering || busy}
                            onClick={() => void workflow.steer(item.text, item.id).catch(() => undefined)}
                          >
                            {t("thread.steerNow")}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="portal-queue-icon-btn"
                          disabled={busy}
                          onClick={() => {
                            setEditingId(item.id);
                            setEditingText(inlineReferencePlainText(splitMessageFiles(item.text).text));
                          }}
                          aria-label={t("thread.queueEdit")}
                        >
                          <PencilIcon size={14} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="portal-queue-icon-btn is-danger"
                          disabled={busy}
                          onClick={() => removeItem(item.id)}
                          aria-label={t("thread.queueDelete")}
                        >
                          <Trash2Icon size={14} aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {removed ? (
        <div className="portal-queue-undo" role="status">
          <span>{t("thread.queueRemoved")}</span>
          <button
            type="button"
            onClick={() => {
              workflow.restoreItem(removed);
              setRemoved(null);
            }}
          >
            <Undo2Icon size={14} aria-hidden="true" />
            {t("thread.undo")}
          </button>
        </div>
      ) : null}
    </div>
  );
}
