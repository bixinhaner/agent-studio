import { type FC, useContext, useEffect } from "react";
import { CirclePauseIcon, PlayIcon } from "lucide-react";
import { useAuiState } from "@assistant-ui/store";
import { hasPartialAnswer, answerOutcome } from "./answer-outcome";
import { usePortalComposerWorkflow } from "./composer-workflow";
import { usePortalI18n } from "./i18n";
import { ThreadMutationReadOnlyContext } from "./portal-contexts";

/** Handled by the open composer, which keeps the user's draft and applies the access checks. */
const CONTINUE_ANSWER_EVENT = "agent-studio:portal-continue-answer";

export function useContinueAnswerRequest(continueAnswer: () => void): void {
  useEffect(() => {
    const handle = (event: Event) => {
      // Only one composer may answer the request.
      if (event.defaultPrevented) return;
      event.preventDefault();
      continueAnswer();
    };
    window.addEventListener(CONTINUE_ANSWER_EVENT, handle);
    return () => window.removeEventListener(CONTINUE_ANSWER_EVENT, handle);
  }, [continueAnswer]);
}

/** Under an answer that was stopped: says so, and offers to continue the latest one. */
export const StoppedAnswerNotice: FC = () => {
  const { t } = usePortalI18n();
  const readOnly = useContext(ThreadMutationReadOnlyContext);
  const workflow = usePortalComposerWorkflow();
  const stopped = useAuiState((s) => answerOutcome(s.message) === "stopped");
  const partial = useAuiState((s) => hasPartialAnswer(s.message.content as readonly unknown[]));
  const isLatest = useAuiState((s) => s.thread.messages.at(-1)?.id === s.message.id);
  const threadRunning = useAuiState((s) => s.thread.isRunning);
  if (!stopped) return null;
  // Right after stopping, the composer already offers the same action.
  const canContinue = isLatest && !threadRunning && !readOnly && workflow.pausedReason !== "interrupted";
  return (
    <div className="assistant-stopped-notice" role="note">
      <CirclePauseIcon size={15} aria-hidden="true" />
      <span>{t(partial ? "thread.stoppedPartial" : "thread.stoppedEmpty")}</span>
      {canContinue ? (
        <button type="button" onClick={() => window.dispatchEvent(new Event(CONTINUE_ANSWER_EVENT, { cancelable: true }))}>
          <PlayIcon size={13} aria-hidden="true" />
          {t("thread.continueAnswer")}
        </button>
      ) : null}
    </div>
  );
};
