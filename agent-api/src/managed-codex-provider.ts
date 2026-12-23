import { appConfig } from "./config.js";
import { applyCodexMemoryToProviderSnapshot } from "./codex-memory-config.js";
import { CODEX_MODEL_CATALOG_CONFIG_KEY, ensureDeepSeekModelCatalogFile } from "./codex-deepseek-catalog.js";
import { deepSeekProxyBaseUrl } from "./deepseek-request-proxy.js";
import type { CodexRuntimeOptions } from "./codex-runtime.js";
import {
  normalizeModel,
  normalizeReasoningEffortForModel,
  type ReasoningEffort
} from "./model-config.js";
import type { SystemSettingsVersionRecord } from "./system-settings/types.js";

export type ManagedCodexProviderKind = "chatgpt" | "openai_api" | "azure_openai";

const OPENAI_COMPATIBLE_PROVIDER_ID = "agentstudio_openai_compatible";

export type ManagedCodexProviderConfig = {
  providerKind: ManagedCodexProviderKind;
  baseUrl?: string;
  azureApiVersion?: string;
  defaultModel: string;
  defaultReasoningEffort: ReasoningEffort;
  /** Admin-set compaction threshold for DeepSeek; unset means DEEPSEEK_AUTO_COMPACT_TOKEN_LIMIT. */
  autoCompactThreshold?: number;
};

export type ManagedCodexProviderSecrets = {
  apiKey?: string;
};

export type ManagedCodexProviderSnapshot = {
  version: 1;
  kind: ManagedCodexProviderKind;
  source: "local_auth" | "integration";
  integrationInstanceId?: string;
  integrationSlug?: string;
  integrationUpdatedAt?: string;
  config: ManagedCodexProviderConfig;
  secrets: ManagedCodexProviderSecrets;
  runtimeOptions: CodexRuntimeOptions;
};

export type ManagedCodexProviderInstance = {
  id: string;
  slug: string;
  status: string;
  updatedAt?: string;
  config?: Record<string, unknown>;
  secretState?: Record<string, unknown>;
};

type ProviderConfigInput = {
  config?: Record<string, unknown>;
  secrets?: Record<string, unknown>;
  fallbackModel?: string;
  fallbackReasoningEffort?: ReasoningEffort;
};

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, unknown>;
}

function asString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

function asReasoningEffort(value: unknown): ReasoningEffort | undefined {
  const normalized = asString(value);
  if (!normalized) return undefined;
  return normalized as ReasoningEffort;
}

function asProviderKind(value: unknown): ManagedCodexProviderKind | undefined {
  const normalized = asString(value);
  if (normalized === "chatgpt" || normalized === "openai_api" || normalized === "azure_openai") {
    return normalized;
  }
  return undefined;
}

function normalizeAzureBaseUrl(baseUrl: unknown): string | undefined {
  const normalized = asString(baseUrl);
  if (!normalized) return undefined;
  return normalized.endsWith("/openai") ? normalized : `${normalized.replace(/\/+$/, "")}/openai`;
}

function normalizeAzureApiVersion(value: unknown): string | undefined {
  return asString(value);
}

function requireField(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

function mergeRuntimeConfig(
  base: Record<string, unknown> | undefined,
  override: Record<string, unknown> | undefined
): Record<string, unknown> | undefined {
  if (!base && !override) return undefined;
  if (!base) return override ? structuredClone(override) : undefined;
  if (!override) return structuredClone(base);
  const merged: Record<string, unknown> = structuredClone(base);
  for (const [key, value] of Object.entries(override)) {
    const current = merged[key];
    merged[key] =
      asRecord(current) && asRecord(value)
        ? mergeRuntimeConfig(asRecord(current), asRecord(value))
        : structuredClone(value);
  }
  return merged;
}

function persistedRuntimeConfigOverrides(value: unknown): Record<string, unknown> | undefined {
  const config = asRecord(value);
  if (!config) return undefined;
  const picked: Record<string, unknown> = {};
  for (const key of ["features", "memories"]) {
    if (asRecord(config[key])) {
      picked[key] = structuredClone(config[key]);
    }
  }
  return Object.keys(picked).length > 0 ? picked : undefined;
}

export function createLocalAuthProviderSnapshot(input?: {
  integrationInstanceId?: string;
  integrationSlug?: string;
  integrationUpdatedAt?: string;
  fallbackModel?: string;
  fallbackReasoningEffort?: ReasoningEffort;
}): ManagedCodexProviderSnapshot {
  const defaultModel = normalizeModel(input?.fallbackModel || appConfig.defaultModel);
  const defaultReasoningEffort = normalizeReasoningEffortForModel(
    defaultModel,
    input?.fallbackReasoningEffort || appConfig.defaultReasoningEffort
  );
  const config: ManagedCodexProviderConfig = {
    providerKind: "chatgpt",
    defaultModel,
    defaultReasoningEffort
  };
  return {
    version: 1,
    kind: "chatgpt",
    source: input?.integrationInstanceId ? "integration" : "local_auth",
    integrationInstanceId: input?.integrationInstanceId,
    integrationSlug: input?.integrationSlug,
    integrationUpdatedAt: input?.integrationUpdatedAt,
    config,
    secrets: {},
    runtimeOptions: {}
  };
}

export function normalizeManagedCodexProviderConfig(input: ProviderConfigInput = {}): ManagedCodexProviderConfig {
  const config = asRecord(input.config) ?? {};
  const kind = asProviderKind(config.providerKind) ?? "chatgpt";
  const fallbackModel = normalizeModel(input.fallbackModel || appConfig.defaultModel);
  const preferredModel = normalizeModel(asString(config.defaultModel) || fallbackModel);
  const defaultReasoningEffort = normalizeReasoningEffortForModel(
    preferredModel,
    asReasoningEffort(config.defaultReasoningEffort) ?? input.fallbackReasoningEffort ?? appConfig.defaultReasoningEffort
  );

  return {
    providerKind: kind,
    baseUrl: kind === "azure_openai" ? normalizeAzureBaseUrl(config.baseUrl) : asString(config.baseUrl),
    azureApiVersion: kind === "azure_openai" ? normalizeAzureApiVersion(config.azureApiVersion) : undefined,
    defaultModel: preferredModel,
    defaultReasoningEffort,
    autoCompactThreshold: normalizeAutoCompactThreshold(config.autoCompactThreshold)
  };
}

// Above the 475K GPT window, so threads carried over from GPT fit without a forced compaction.
export const DEEPSEEK_AUTO_COMPACT_TOKEN_LIMIT = 600_000;
// Below this Codex compacts nearly every turn of a tool-heavy thread; above it a turn can overflow the 950K usable window.
export const AUTO_COMPACT_THRESHOLD_RANGE = { min: 128_000, max: 900_000 } as const;

/** Integer token count inside AUTO_COMPACT_THRESHOLD_RANGE, otherwise undefined (use the default). */
export function normalizeAutoCompactThreshold(value: unknown): number | undefined {
  const parsed = typeof value === "string" && value.trim() ? Number(value) : value;
  if (typeof parsed !== "number" || !Number.isInteger(parsed)) return undefined;
  if (parsed < AUTO_COMPACT_THRESHOLD_RANGE.min || parsed > AUTO_COMPACT_THRESHOLD_RANGE.max) return undefined;
  return parsed;
}

function isDeepSeekBaseUrl(baseUrl: string): boolean {
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    return host === "deepseek.com" || host.endsWith(".deepseek.com");
  } catch {
    return false;
  }
}

/**
 * Codex has no metadata for DeepSeek models and falls back to a ~258K window. Threads carried over
 * from GPT (up to 475K) then look oversized, and Codex compacts them with the previous GPT model
 * before every turn, which DeepSeek rejects, so the turn fails. deepseek-flash and deepseek-v4-pro
 * both have a 1M context (api-docs.deepseek.com), given to Codex through a model catalog file.
 * Only the DeepSeek endpoint gets these limits; ChatGPT sign-in and other gateways keep Codex's own.
 */
function providerContextLimits(baseUrl: string, autoCompactThreshold?: number): Record<string, unknown> {
  if (!isDeepSeekBaseUrl(baseUrl)) return {};
  const limits: Record<string, unknown> = {
    model_auto_compact_token_limit: autoCompactThreshold ?? DEEPSEEK_AUTO_COMPACT_TOKEN_LIMIT
  };
  try {
    limits[CODEX_MODEL_CATALOG_CONFIG_KEY] = ensureDeepSeekModelCatalogFile(appConfig.codex.sessionHomeRoot);
  } catch {
    // Without the catalog DeepSeek still runs, on Codex's fallback window.
  }
  return limits;
}

/** DeepSeek traffic goes through the local proxy that keeps image-heavy requests under its body limit. */
function providerRequestBaseUrl(baseUrl: string): string {
  if (!appConfig.deepSeekRequestProxy) return baseUrl;
  return deepSeekProxyBaseUrl(baseUrl, appConfig.port) ?? baseUrl;
}

export function createManagedCodexProviderSnapshot(input: ProviderConfigInput & {
  integrationInstanceId?: string;
  integrationSlug?: string;
  integrationUpdatedAt?: string;
  source?: ManagedCodexProviderSnapshot["source"];
} = {}): ManagedCodexProviderSnapshot {
  const config = normalizeManagedCodexProviderConfig(input);
  const secretsRecord = asRecord(input.secrets) ?? {};
  const secrets: ManagedCodexProviderSecrets = {
    apiKey: asString(secretsRecord.apiKey)
  };

  const runtimeOptions: CodexRuntimeOptions = {};

  if (config.providerKind === "openai_api") {
    requireField(secrets.apiKey, "OpenAI API key is required");
    runtimeOptions.apiKey = secrets.apiKey;
    if (config.baseUrl) {
      // Custom gateways can implement the Responses API without supporting Codex's
      // OpenAI-only /responses/compact endpoint. A named provider keeps normal
      // calls on the gateway while letting Codex fall back to local compaction.
      runtimeOptions.config = {
        ...providerContextLimits(config.baseUrl, config.autoCompactThreshold),
        model_provider: OPENAI_COMPATIBLE_PROVIDER_ID,
        model_providers: {
          [OPENAI_COMPATIBLE_PROVIDER_ID]: {
            name: "Agent Studio OpenAI Compatible",
            base_url: providerRequestBaseUrl(config.baseUrl),
            env_key: "CODEX_API_KEY",
            wire_api: "responses"
          }
        }
      };
    } else {
      runtimeOptions.baseUrl = config.baseUrl;
    }
  }

  if (config.providerKind === "azure_openai") {
    requireField(config.baseUrl, "Azure OpenAI base URL is required");
    requireField(config.azureApiVersion, "Azure OpenAI API version is required");
    requireField(secrets.apiKey, "Azure OpenAI API key is required");
    runtimeOptions.config = {
      model_provider: "azure",
      model_providers: {
        azure: {
          name: "Azure OpenAI",
          base_url: config.baseUrl,
          env_key: "AZURE_OPENAI_API_KEY",
          query_params: {
            "api-version": config.azureApiVersion
          },
          wire_api: "responses"
        }
      }
    };
    runtimeOptions.envOverrides = {
      AZURE_OPENAI_API_KEY: secrets.apiKey
    };
  }

  return {
    version: 1,
    kind: config.providerKind,
    source: input.source ?? (input.integrationInstanceId ? "integration" : "local_auth"),
    integrationInstanceId: input.integrationInstanceId,
    integrationSlug: input.integrationSlug,
    integrationUpdatedAt: input.integrationUpdatedAt,
    config,
    secrets,
    runtimeOptions
  };
}

/**
 * Threads keep the provider snapshot taken when they started, so a threshold the admin changes later is
 * applied here on each resolve. Only snapshots that already carry a DeepSeek limit are touched.
 */
export function withAutoCompactThreshold(
  snapshot: ManagedCodexProviderSnapshot,
  autoCompactThreshold: number | undefined
): ManagedCodexProviderSnapshot {
  const config = snapshot.runtimeOptions.config;
  if (!config || !("model_auto_compact_token_limit" in config)) return snapshot;
  const limit = autoCompactThreshold ?? DEEPSEEK_AUTO_COMPACT_TOKEN_LIMIT;
  if (config.model_auto_compact_token_limit === limit && snapshot.config.autoCompactThreshold === autoCompactThreshold) {
    return snapshot;
  }
  return {
    ...snapshot,
    config: { ...snapshot.config, autoCompactThreshold },
    runtimeOptions: { ...snapshot.runtimeOptions, config: { ...config, model_auto_compact_token_limit: limit } }
  };
}

export function normalizeManagedCodexProviderSnapshot(
  value: unknown
): ManagedCodexProviderSnapshot | undefined {
  const snapshot = asRecord(value);
  if (!snapshot) return undefined;
  try {
    const config = normalizeManagedCodexProviderConfig({
      config: asRecord(snapshot.config),
      fallbackModel: appConfig.defaultModel,
      fallbackReasoningEffort: appConfig.defaultReasoningEffort
    });
    const normalized = createManagedCodexProviderSnapshot({
      config,
      secrets: {
        apiKey: asString(asRecord(snapshot.secrets)?.apiKey)
      },
      integrationInstanceId: asString(snapshot.integrationInstanceId),
      integrationSlug: asString(snapshot.integrationSlug),
      integrationUpdatedAt: asString(snapshot.integrationUpdatedAt),
      source: snapshot.source === "integration" ? "integration" : "local_auth"
    });
    const persistedConfig = persistedRuntimeConfigOverrides(asRecord(snapshot.runtimeOptions)?.config);
    if (!persistedConfig) return normalized;
    return {
      ...normalized,
      runtimeOptions: {
        ...normalized.runtimeOptions,
        config: mergeRuntimeConfig(normalized.runtimeOptions.config, persistedConfig)
      }
    };
  } catch {
    return undefined;
  }
}

export function resolveManagedCodexDefaults(input: {
  systemSettings?: SystemSettingsVersionRecord | undefined;
  providerSnapshot?: ManagedCodexProviderSnapshot | undefined;
  model?: string | undefined;
  reasoningEffort?: ReasoningEffort | undefined;
  /** Effort an admin set for this user; wins over the thread, the client and the run profile. */
  userReasoningEffort?: string | undefined;
  /** The run profile's model list wins over a stored or client-sent model outside it. */
  runProfile?: { defaultModel?: string; allowedModels?: string[]; defaultReasoningEffort?: string } | undefined;
}): { model: string; reasoningEffort: ReasoningEffort } {
  const systemDefaults = input.systemSettings?.payload.platformDefaults;
  const allowedModels = (input.runProfile?.allowedModels ?? []).map(normalizeModel);
  const profileDefaultModel = asString(input.runProfile?.defaultModel);
  // A thread keeps the model it was created with, and a page loaded before an admin changed
  // models still sends the old one. A provider switch then turns that into a request the new
  // provider rejects, so a model the run profile no longer allows falls back to its default.
  if (input.model && profileDefaultModel && allowedModels.length > 0 && !allowedModels.includes(normalizeModel(input.model))) {
    return resolveManagedCodexDefaults({
      ...input,
      runProfile: undefined,
      model: profileDefaultModel,
      reasoningEffort: asReasoningEffort(input.runProfile?.defaultReasoningEffort)
    });
  }
  const preferredModel = normalizeModel(
    input.model ||
      asString(systemDefaults?.model) ||
      input.providerSnapshot?.config.defaultModel ||
      appConfig.defaultModel
  );
  const preferredReasoning = normalizeReasoningEffortForModel(
    preferredModel,
    asReasoningEffort(input.userReasoningEffort) ||
      input.reasoningEffort ||
      asReasoningEffort(systemDefaults?.reasoningEffort) ||
      input.providerSnapshot?.config.defaultReasoningEffort ||
      appConfig.defaultReasoningEffort
  );
  return {
    model: preferredModel,
    reasoningEffort: preferredReasoning
  };
}

export class ManagedCodexProviderResolver {
  constructor(
    private readonly dependencies: {
      integrations: {
        listOpenAICodexInstances(): Promise<ManagedCodexProviderInstance[]>;
      };
      systemSettings?: {
        getCurrentPublished(): Promise<SystemSettingsVersionRecord | undefined>;
      };
    }
  ) {}

  async getPublishedSystemSettings(): Promise<SystemSettingsVersionRecord | undefined> {
    return this.dependencies.systemSettings?.getCurrentPublished();
  }

  async resolveActiveProviderSnapshot(): Promise<ManagedCodexProviderSnapshot> {
    const published = await this.dependencies.systemSettings?.getCurrentPublished();
    const memorySettings = published?.payload.codexMemory;
    const preferredSource = asString(published?.payload.platformDefaults.provider);
    if (preferredSource === "local_auth" || preferredSource === "chatgpt") {
      return applyCodexMemoryToProviderSnapshot(createLocalAuthProviderSnapshot(), memorySettings);
    }

    const instances = await this.dependencies.integrations.listOpenAICodexInstances();
    const active = instances.find((item) => item.status === "active");
    if (!active) {
      return applyCodexMemoryToProviderSnapshot(createLocalAuthProviderSnapshot(), memorySettings);
    }
    return applyCodexMemoryToProviderSnapshot(
      createManagedCodexProviderSnapshot({
        config: active.config,
        secrets: active.secretState,
        integrationInstanceId: active.id,
        integrationSlug: active.slug,
        integrationUpdatedAt: active.updatedAt,
        source: "integration"
      }),
      memorySettings
    );
  }
}
