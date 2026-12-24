import { describe, expect, it } from "vitest";

import type { PortalRuntimeOptions, RuntimeModeSnapshot } from "../modes/types";
import { displayedReasoningEffort } from "./runtime-run-config";

const mode = { runtimeProfile: { defaultReasoningEffort: "medium" } } as RuntimeModeSnapshot;
const options = (userReasoningEffort?: string) => ({ userReasoningEffort }) as PortalRuntimeOptions;

describe("displayedReasoningEffort", () => {
  it("shows the effort set for the user on new tasks and on tasks saved with another effort", () => {
    expect(displayedReasoningEffort(options("high"), mode, undefined)).toBe("high");
    expect(displayedReasoningEffort(options("high"), mode, "medium")).toBe("high");
  });

  it("keeps the task effort, then the assistant default, for other users", () => {
    expect(displayedReasoningEffort(options(), mode, "low")).toBe("low");
    expect(displayedReasoningEffort(options(), mode, undefined)).toBe("medium");
  });
});
