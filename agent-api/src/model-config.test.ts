import { describe, expect, it } from "vitest";
import {
  fallbackModelCatalog,
  normalizeReasoningEffortForModel,
  validateModelCapabilitySelection
} from "./model-config.js";

describe("model-config", () => {
  it("normalizes GPT-6.3 Astra efforts to medium by default and drops unsupported levels", () => {
    expect(normalizeReasoningEffortForModel("gpt-6.3-astra", "high")).toBe("high");
    expect(normalizeReasoningEffortForModel("gpt-6.3-astra", "ultra")).toBe("ultra");
    expect(normalizeReasoningEffortForModel("gpt-6.3-astra", undefined)).toBe("medium");
    expect(normalizeReasoningEffortForModel("gpt-6.3-astra", "none")).toBe("medium");
    expect(normalizeReasoningEffortForModel("gpt-6.3-astra", "persistent" as never)).toBe("medium");
  });

  it.each(["gpt-6.2-sol", "gpt-6.2-astra"])("normalizes %s efforts using the verified Codex capabilities", (id) => {
    expect(normalizeReasoningEffortForModel(id, "high")).toBe("high");
    expect(normalizeReasoningEffortForModel(id, "ultra")).toBe("ultra");
    expect(normalizeReasoningEffortForModel(id, "none")).toBe("low");
    expect(normalizeReasoningEffortForModel(id, "minimal")).toBe("low");
  });

  it("normalizes GPT-6.1 Sol efforts using the verified Codex capabilities", () => {
    expect(normalizeReasoningEffortForModel("gpt-6.1-sol", "high")).toBe("high");
    expect(normalizeReasoningEffortForModel("gpt-6.1-sol", "ultra")).toBe("ultra");
    expect(normalizeReasoningEffortForModel("gpt-6.1-sol", "none")).toBe("low");
    expect(normalizeReasoningEffortForModel("gpt-6.1-sol", "minimal")).toBe("low");
  });

  it.each(["gpt-6-sol", "gpt-6-luna"])("offers %s without changing defaults", (id) => {
    expect(fallbackModelCatalog().models.find(model => model.id === id)).toMatchObject({isDefault:false, defaultReasoningEffort:"medium", contextLimit:1050000});
    expect(normalizeReasoningEffortForModel(id, "max")).toBe("max");
    expect(normalizeReasoningEffortForModel(id, "minimal")).toBe("medium");
  });

  it("offers Astra without changing the default model and rejects unsupported efforts", () => {
    const catalog = fallbackModelCatalog();
    expect(catalog.models.find((model) => model.id === "gpt-6-astra")).toMatchObject({
      label: "GPT-6 Astra", isDefault: false, defaultReasoningEffort: "low",
      supportedReasoningEfforts: ["low", "medium", "high", "xhigh", "max", "ultra"], contextLimit: 1_050_000
    });
    expect(normalizeReasoningEffortForModel("gpt-6-astra", "none")).toBe("low");
    expect(normalizeReasoningEffortForModel("gpt-6-astra", "ultra")).toBe("ultra");
  });

  it("preserves frontier reasoning efforts for gpt-5.5", () => {
    expect(normalizeReasoningEffortForModel("gpt-5.5", "none")).toBe("none");
    expect(normalizeReasoningEffortForModel("gpt-5.5", "xhigh")).toBe("xhigh");
  });

  it("maps legacy minimal reasoning to none for gpt-5.5", () => {
    expect(normalizeReasoningEffortForModel("gpt-5.5", "minimal")).toBe("none");
  });

  it("uses model-specific GPT-5.6 defaults and efforts", () => {
    expect(normalizeReasoningEffortForModel("gpt-5.6-sol")).toBe("low");
    expect(normalizeReasoningEffortForModel("gpt-5.6-terra")).toBe("medium");
    expect(normalizeReasoningEffortForModel("gpt-5.6-luna")).toBe("medium");
    expect(normalizeReasoningEffortForModel("gpt-5.6-sol", "ultra")).toBe("ultra");
    expect(normalizeReasoningEffortForModel("gpt-5.6-luna", "ultra")).toBe("medium");
    expect(normalizeReasoningEffortForModel("gpt-5.6-luna", "max")).toBe("max");
  });

  it("exposes GPT-5.6 fallback capabilities before the runtime upgrade", () => {
    expect(fallbackModelCatalog().models.map((model) => model.id)).toEqual(
      expect.arrayContaining([
        "gpt-5.6-sol",
        "gpt-5.6-terra",
        "gpt-5.6-luna",
        "gpt-5.3-codex",
        "gpt-5.1-codex"
      ])
    );
  });

  it("validates model-specific reasoning without coupling validation to a channel", () => {
    const catalog = fallbackModelCatalog();
    expect(validateModelCapabilitySelection({
      catalog,
      defaultModel: "gpt-5.6-terra",
      allowedModels: ["gpt-5.6-terra"],
      defaultReasoningEffort: "max"
    })).toBeUndefined();
    expect(validateModelCapabilitySelection({
      catalog,
      defaultModel: "gpt-5.6-luna",
      allowedModels: ["gpt-5.6-luna"],
      defaultReasoningEffort: "ultra"
    })).toContain("不支持推理强度 ultra");
    expect(validateModelCapabilitySelection({
      catalog,
      defaultModel: "gpt-5.6-sol",
      allowedModels: ["gpt-5.6-terra"],
      defaultReasoningEffort: "low"
    })).toContain("默认模型必须包含在允许模型中");
  });
});
