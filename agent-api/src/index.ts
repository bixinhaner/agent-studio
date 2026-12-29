import cors, { type CorsOptions } from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

import { isLiveCardsSkillRuntimeEvent, portalA2uiRuntimeHints } from "./a2ui/portal-a2ui.js";
import { portalLocalComputerHints } from "./local-computer-hint.js";
import { registerCommonApiRoutes } from "./app-routes.js";
import { createOrgTeamService } from "./org-team/service.js";
import { createPrismaOrgTeamStore } from "./org-team/store.js";
import { createOrgJoinRequestPublicRouter, createOrgTeamAdminRouter, createOrgTeamPortalRouter } from "./org-team/router.js";
import { createClientErrorReportRouter } from "./operations/client-error-report-router.js";
import { createLiveCardsEventRouter } from "./operations/live-cards-event-router.js";
import {
  createPortalSendFailureRecorder,
  createPortalSendFailureRouter,
  portalSendFailureMessageFields
} from "./operations/portal-send-failure-recorder.js";
import {
  PortalSendFailureRepository,
  type PortalSendFailureRepositoryDb
} from "./persistence/portal-send-failure-repository.js";
import { createBroadcastAdminRouter } from "./admin/broadcast-router.js";
import { createTrainingCatalogAdminRouter } from "./admin/training-catalog-admin-router.js";
import { createConversationRecoveryRouter } from "./admin/conversation-recovery-router.js";
import { createPortalPresenceRouter } from "./admin/portal-presence.js";
import { createAdminRouter } from "./admin/router.js";
import { SecurityDomainAccessControl } from "./security-domains/access-control.js";
import { createMonitoringRouter } from "./admin/monitoring-router.js";
import { createRbacRouter } from "./admin/rbac-router.js";
import { deployDrainFilesForRole, readDeploymentDrainReason } from "./deploy-drain.js";
import { ChatClusterView, FORWARDED_BY_HEADER, type ChatPeerStatus, type OwnedRuns, type RunKey } from "./chat-cluster/cluster.js";
import {
  createChatClusterRoutingMiddleware,
  forwardRequestToPeer,
  inFlightForwardCount,
  resolveChatRunKey
} from "./chat-cluster/forwarding.js";
import { CHAT_SLOT_RETIRED_EXIT_CODE, ChatRetirementController } from "./chat-cluster/retirement.js";
import { ServiceHealthAlertReporter, serviceHealthAlertSchema } from "./operations/service-health-alert-reporter.js";
import { createAdminAccessRequestRouter } from "./access-requests/admin-router.js";
import { createPublicAccessRequestRouter } from "./access-requests/public-router.js";
import { createAccessRequestReviewRouter } from "./access-requests/review-router.js";
import { createAccessRequestService } from "./access-requests/service.js";
import { resolveCrestUser } from "./auth/crest-user.js";
import { createAuthRouter } from "./auth/router.js";
import {
  createCurrentUserMiddleware,
  requireCurrentOrganization,
  requireCurrentUser,
  requireInternalOrganizationMember
} from "./auth/current-user.js";
import { createRequirePermission } from "./auth/permission-guard.js";
import { isInternalOrganizationType, resolveResourceRoleIds } from "./auth/resource-role-context.js";
import { BRAND_EMPLOYEE_MEMBERSHIP_TYPE, isExternalPortalActor, isInternalPortalActor } from "./auth/portal-audience.js";
import { classifyPortalRole } from "./portal/role-profile.js";
import { createTeamUsageService, TeamUsageAccessError } from "./portal/team-usage-service.js";
import { createPersonalUsageService } from "./portal/personal-usage-service.js";
import { CodexMemoryReadObserver } from "./codex-memory/memory-read-observer.js";
import { createPortalMemoryRouter } from "./codex-memory/portal-memory-router.js";
import { applyModelDisplayNames, fetchProviderModelNames, readModelDisplayNames } from "./provider-model-labels.js";
import { PortalMemoryService } from "./codex-memory/portal-memory-service.js";
import { DingTalkPushService } from "./notifications/dingtalk-push-service.js";
import { createNotificationSubscriptionRouter } from "./notifications/subscription-router.js";
import { NotificationSubscriptionService } from "./notifications/subscription-service.js";
import { createLoopbackScheduledTurnExecutor } from "./scheduled-tasks/loopback-executor.js";
import { createScheduledTaskRouter } from "./scheduled-tasks/router.js";
import { ScheduledTaskService } from "./scheduled-tasks/service.js";
import { createDingTalkClient, type DingTalkClient, type DingTalkConfig } from "./auth/dingtalk.js";
import { createAuthEmailSender, createBrandAwareEmailSender } from "./auth/email.js";
import {
  ensureInternalOrganization,
  INTERNAL_ORGANIZATION_ID,
  INTERNAL_ORGANIZATION_MEMBERSHIP_TYPE,
  INTERNAL_ORGANIZATION_SLUG
} from "./auth/internal-organization.js";
import { createOAuthStateCookieManager, createSessionCookieManager } from "./auth/session-cookie.js";
import {
  resolveArtifactAccessPolicy,
  type ArtifactAccessActor,
  type ResolvedArtifactAccessPolicy
} from "./artifacts/thread-artifact-policy.js";
import {
  detectSecretLikeContent,
  inlineVisualizationDirectory,
  inlineVisualizationRuntimeHint,
  InlineVisualizationArtifactError,
  loadInlineVisualization
} from "./artifacts/inline-visualization-artifact.js";
import {
  collectRuntimeGeneratedImageChanges,
  extractRuntimeFileChanges,
  materializeRuntimeGeneratedImageChanges,
  type RuntimeFileChange
} from "./artifacts/runtime-generated-artifacts.js";
import {
  collectGeneratedArtifactChanges,
  collectSkillDraftChanges,
  extractReferencedArtifactChanges,
  publishRuntimeScratchDeliverable,
  runtimeScratchDeliverableTarget,
  selectGeneratedArtifactChanges
} from "./artifacts/generated-artifact-discovery.js";
import {
  ARTIFACT_PUBLICATION_HINT,
  collectPublishedArtifactChanges
} from "./artifacts/artifact-publication.js";
import {
  NativeCodexSkillService,
  type CodexHomeCapabilityReconciliation,
  type MaterializedCodexSkillInput
} from "./codex-skills/native-codex-skill-service.js";
import { InstalledPluginService } from "./codex-plugins/installed-plugin-service.js";
import { installedVisualizeSkillUsesDurableDirectory } from "./codex-plugins/managed-plugins.js";
import { CodexSkillService } from "./codex-skills/codex-skill-service.js";
import { createAdminCodexSkillRouter, createPortalCodexSkillRouter } from "./codex-skills/router.js";
import { BroadcastService } from "./collaboration/broadcast-service.js";
import { BroadcastAudienceResolver } from "./collaboration/broadcast-audience.js";
import { InboxProjectionService } from "./collaboration/inbox-projection-service.js";
import { createCollaborationRouter } from "./collaboration/router.js";
import { ThreadCollaborationService } from "./collaboration/thread-collaboration-service.js";
import { appConfig, resolveWorkspace } from "./config.js";
import { createAdminBillingRouter, createPortalBillingRouter } from "./billing/router.js";
import { BillingService } from "./billing/service.js";
import { CodexRuntime } from "./codex-runtime.js";
import { presentCodexRuntimeError } from "./codex-runtime-user-error.js";
import { sendBufferContent, sendFileContent } from "./files/raw-content-response.js";
import { resolveLinkedThreadFileAbsolutePath } from "./files/thread-file-link-fallback.js";
import { CodexModelCatalogService } from "./codex-model-catalog.js";
import {
  configureCodexAppServerTelemetry,
  isAppServerRuntimeEnabled,
  isCodexThreadWriterConflict,
  releaseIdleCodexThreadWriters,
  shutdownCodexAppServerRuntime
} from "./codex-app-server-runtime.js";
import { CodexQuotaSnapshotService } from "./operations/codex-quota-snapshot-service.js";
import { CodexQuotaSnapshotRepository, type CodexQuotaSnapshotRepositoryDb } from "./persistence/codex-quota-snapshot-repository.js";
import { closeCodexThreadRuntimeLeasePool, withCodexThreadRuntimeLease } from "./codex-thread-runtime-lease.js";
import {
  assertCodexThreadContinuity,
  resolveCodexThreadContinuity,
  resolveCodexThreadContinuityWithHistory
} from "./codex-thread-continuity.js";
import { applyCodexMemoryToProviderSnapshot, codexMemoryGenerationActive, mergeCodexConfig } from "./codex-memory-config.js";
import {
  CodexMemoryEngine,
  codexHomeFromRunConfig as codexHomeFromMemoryRunConfig,
  codexRunConfigHasExternalContext,
  resolveLlmConfig as resolveCodexMemoryLlmConfig
} from "./codex-memory/engine.js";
import { MemoryTranslationService } from "./codex-memory/memory-translation.js";
import { syncAgentStudioMemoryProjection } from "./codex-memory/user-memory.js";
import { createCodexMemoryAdminRouter } from "./codex-memory/router.js";
import { orderAssistantContentParts } from "./messages/assistant-content-order.js";
import { resolveCompletedAssistantText } from "./messages/assistant-completion.js";
import { EnterpriseContextService, type EnterpriseContextChannel } from "./enterprise-context-service.js";
import { sendOfficePdfPreview } from "./files/office-preview-service.js";
import {
  detectedContentType,
  sendStructuredPreview,
  type StructuredPreviewMode
} from "./files/structured-preview-service.js";
import {
  buildSharedRuntimeEnv,
  ensureRuntimeWorkspaceTmp,
  inspectSharedRuntime,
  sharedRuntimeHint,
  syncSharedRuntimeCleanupPolicy
} from "./shared-runtime.js";
import {
  buildToolRuntimeEnv,
  ensureToolRuntimeEnvDirs,
  SCRATCH_SPACE_HINT,
  TOOL_RUNTIME_FRESHNESS_HINT
} from "./tool-runtime-env.js";
import { WORKLOAD_MEMORY_HINT, workloadIsolationRequired, workloadNodeOptions } from "./workload-isolation.js";
import { markThreadWorkspaceActive, restoreOffloadedThreadFiles } from "./thread-file-offload.js";
import { getDbClient } from "./db/client.js";
import {
  ManagedCodexProviderResolver,
  createLocalAuthProviderSnapshot,
  normalizeAutoCompactThreshold,
  resolveManagedCodexDefaults,
  withAutoCompactThreshold,
  type ManagedCodexProviderInstance,
  type ManagedCodexProviderSnapshot
} from "./managed-codex-provider.js";
import { DepartmentRepository, type DepartmentRepositoryDb } from "./persistence/department-repository.js";
import {
  DepartmentMembershipRepository,
  type DepartmentMembershipRepositoryDb
} from "./persistence/department-membership-repository.js";
import {
  CostProfileRepository,
  type CostProfileRepositoryDb
} from "./persistence/cost-profile-repository.js";
import { QuotaPolicyRepository, type QuotaPolicyRepositoryDb } from "./persistence/quota-policy-repository.js";
import {
  ResourceAccessLogRepository,
  type ResourceAccessLogRepositoryDb
} from "./persistence/resource-access-log-repository.js";
import { SyncJobRepository, type SyncJobRepositoryDb } from "./persistence/sync-job-repository.js";
import { BroadcastRepository, type BroadcastRepositoryDb } from "./persistence/broadcast-repository.js";
import { createZendeskAdminRouter, handleZendeskWebhookRequest, ZendeskIntegrationService } from "./integrations/zendesk/index.js";
import {
  ZendeskAiReviewEmailReminderScheduler,
  ZendeskAiReviewEmailReminderService
} from "./integrations/zendesk/ai-review-email-reminder-service.js";
import { ZendeskSettingsStore } from "./integrations/zendesk/settings-store.js";
import type {
  ZendeskAgentDecision,
  ZendeskCommentPayload,
  ZendeskIntegrationSettings,
  ZendeskRequesterPayload,
  ZendeskTicketContext
} from "./integrations/zendesk/types.js";
import {
  ensureThreadUploadInRunConfig,
  noModelUsageSnapshot,
  replaceLiveRuntimeSession,
  stripInternalRunConfigMetadata,
  startLiveRuntimeSession,
  type RuntimeStreamEvent,
  type RuntimeUsageSnapshot
} from "./live-runtime-session.js";
import { REASONING_EFFORT_VALUES, fallbackModelCatalog, normalizeModel, normalizeReasoningEffortForModel, type CodexModelCapability } from "./model-config.js";
import { importLegacyThreadsFromJson } from "./persistence/json-import.js";
import { createServiceTokenMiddleware } from "./service-token.js";
import {
  createRuntimeStartupTimer,
  type RuntimeStartupTimer
} from "./runtime-startup-timing.js";
import {
  DEPLOYMENT_DRAIN_ERROR_CODE,
  assertDeploymentAllowsRuntimeStart,
  isDeploymentDrainError
} from "./portal/deployment-drain.js";
import {
  presentPortalFailure,
  type PortalFailurePresentation
} from "./portal/chat-failure-presentation.js";
import { portalFailedAssistantMessage } from "./portal/chat-failure-message.js";
import { createPortalPartialSnapshot, PortalPartialAnswerCollector, type PortalPartialAssistantSnapshot } from "./portal/chat-partial-answer.js";
import {
  findBlockingPortalActiveChatRun,
  findPortalChatRunById,
  findPortalPreflightChatRun,
  gcPortalActiveChatRuns,
  portalActiveChatRuns,
  portalPreflightChatRuns,
  registerPortalPreflightChatRun,
  type PortalActiveChatRun
} from "./portal/portal-run-registry.js";
import { portalStoppedAssistantMessage } from "./portal/chat-stopped-message.js";
import { portalLiveAssistantMessage, portalLiveAssistantMessageId } from "./portal/chat-live-answer.js";
import {
  portalAutoRecoveryPrompt,
  portalRuntimeEventHasAnySideEffect,
  portalRuntimeEventHasNonResumableSideEffect,
  portalRuntimeEventIndicatesTurnStarted,
  portalRuntimeEventStartsFinalAnswer,
  planPortalChatRetry
} from "./portal/chat-auto-recovery.js";
import {
  classifyUpstreamTransientError,
  UPSTREAM_RETRY_DELAYS_MS,
  waitUnlessAborted,
  type UpstreamTransientErrorKind
} from "./operations/upstream-transient-error.js";
import {
  UpstreamWaitTracker,
  upstreamWaitUsageMetadata,
  type UpstreamWaitNotice
} from "./operations/upstream-wait.js";
import {
  preserveCompletedPortalAssistantMessage,
  repairPortalAssistantCompletionStatus
} from "./portal/chat-message-precedence.js";
import { startWithMissingCodexRolloutRecovery } from "./portal/codex-thread-recovery.js";
import { guardPortalThreadModeChange } from "./portal/thread-mode-guard.js";
import {
  assertPortalAssistantHasUserParent,
  assertPortalMessageRepositoryIntegrity
} from "./portal/message-integrity.js";
import { mergePortalClientRepositoryReplacement } from "./portal/message-server-authority.js";
import { resolveThreadDeleteMode } from "./thread-delete-policy.js";
import { SessionRepository, type SessionRecord, type SessionRepositoryDb } from "./persistence/session-repository.js";
import {
  ThreadCollaborationRepository,
  type ThreadCollaborationRepositoryDb
} from "./persistence/thread-collaboration-repository.js";
import { ThreadCommentRepository, type ThreadCommentRepositoryDb } from "./persistence/thread-comment-repository.js";
import {
  ThreadRepository,
  storedTurnDelivery,
  type ReasoningEffort,
  type ThreadFeedback,
  type ThreadRecord,
  type ThreadRepositoryDb
} from "./persistence/thread-repository.js";
import { REQUESTED_PARENT_RUN_CONFIG_KEY, replyToMessageId } from "./persistence/message-timeline.js";
import {
  ThreadArtifactRepository,
  type ThreadArtifactRecord,
  type ThreadArtifactRepositoryDb
} from "./persistence/thread-artifact-repository.js";
import {
  ThreadPublicShareRepository,
  type ThreadPublicShareRepositoryDb
} from "./persistence/thread-public-share-repository.js";
import { ThreadShareRepository, type ThreadShareRepositoryDb } from "./persistence/thread-share-repository.js";
import {
  ThreadReadStateRepository,
  type ThreadReadStateRepositoryDb
} from "./persistence/thread-read-state-repository.js";
import {
  PortalSteerEventRepository,
  type PortalSteerEventRecord,
  type PortalSteerEventRepositoryDb
} from "./persistence/portal-steer-event-repository.js";
import {
  ExternalConversationBindingRepository,
  type ExternalConversationBindingRecord,
  type ExternalConversationBindingRepositoryDb
} from "./persistence/external-conversation-binding-repository.js";
import { InboxItemRepository, type InboxItemRepositoryDb } from "./persistence/inbox-item-repository.js";
import {
  SubscriptionDenialLogRepository
} from "./persistence/subscription-denial-log-repository.js";
import { SubscriptionGrantRepository } from "./persistence/subscription-grant-repository.js";
import { SubscriptionPlanRepository } from "./persistence/subscription-plan-repository.js";
import { AccessRequestRepository } from "./persistence/access-request-repository.js";
import { AccessRequestAttachmentRepository } from "./persistence/access-request-attachment-repository.js";
import { AccessRequestReviewerRepository } from "./persistence/access-request-reviewer-repository.js";
import { AccessRequestEventRepository } from "./persistence/access-request-event-repository.js";
import { AccessRequestPolicyRepository } from "./persistence/access-request-policy-repository.js";
import { PurchaseProofStorage } from "./access-requests/purchase-proof-storage.js";
import { UsageEventRepository, type UsageEventRepositoryDb } from "./persistence/usage-event-repository.js";
import { UsageRollupRepository, type UsageRollupRepositoryDb } from "./persistence/usage-rollup-repository.js";
import { OrganizationRepository, type OrganizationRepositoryDb } from "./persistence/organization-repository.js";
import {
  OrganizationMembershipRepository,
  type OrganizationMembershipRepositoryDb
} from "./persistence/organization-membership-repository.js";
import { AuthIdentityRepository, type AuthIdentityRepositoryDb } from "./persistence/auth-identity-repository.js";
import {
  CrestDelegationCredentialRepository,
  type CrestDelegationCredentialRepositoryDb
} from "./persistence/crest-delegation-credential-repository.js";
import { OrganizationInviteRepository, type OrganizationInviteRepositoryDb } from "./persistence/organization-invite-repository.js";
import { LoginChallengeRepository, type LoginChallengeRepositoryDb } from "./persistence/login-challenge-repository.js";
import { UserRepository, type UserRepositoryDb } from "./persistence/user-repository.js";
import { RoleRepository, type RoleRepositoryDb } from "./persistence/role-repository.js";
import { PermissionRepository, type PermissionRepositoryDb } from "./persistence/permission-repository.js";
import { UserRoleRepository, type UserRoleRepositoryDb } from "./persistence/user-role-repository.js";
import { RolePermissionRepository, type RolePermissionRepositoryDb } from "./persistence/role-permission-repository.js";
import { AdminAuditLogRepository, type AdminAuditLogRepositoryDb } from "./persistence/admin-audit-log-repository.js";
import {
  ProductFeedbackRepository,
  type ProductFeedbackRepositoryDb
} from "./persistence/product-feedback-repository.js";
import {
  AiResponseReviewRepository,
  type AiResponseReviewRecord,
  type AiResponseReviewRepositoryDb
} from "./persistence/ai-response-review-repository.js";
import { createAiResponseReviewRouter } from "./ai-response-reviews/router.js";
import { AlertEventRepository, type AlertEventRepositoryDb } from "./persistence/alert-event-repository.js";
import { AlertRuleRepository, type AlertRuleRepositoryDb } from "./persistence/alert-rule-repository.js";
import { KnowledgeSetRepository, type KnowledgeSetRepositoryDb } from "./persistence/knowledge-set-repository.js";
import { NotificationRecordRepository, type NotificationRecordRepositoryDb } from "./persistence/notification-record-repository.js";
import { ResourcePolicyRepository, type ResourcePolicyRepositoryDb } from "./persistence/resource-policy-repository.js";
import { RunProfileRepository, type RunProfileRepositoryDb } from "./persistence/run-profile-repository.js";
import { SkillPackageRepository, type SkillPackageRepositoryDb } from "./persistence/skill-package-repository.js";
import { CodexSkillRepository, type CodexSkillRepositoryDb } from "./persistence/codex-skill-repository.js";
import { AgentModeRepository, type AgentModeRepositoryDb } from "./persistence/agent-mode-repository.js";
import { IntegrationInstanceRepository, type IntegrationInstanceRepositoryDb } from "./persistence/integration-instance-repository.js";
import {
  CODEX_OTEL_HOME_HEADER,
  CODEX_OTEL_BILLING_HEADER,
  CODEX_OTEL_PATH,
  CODEX_OTEL_SIGNATURE_HEADER,
  CodexBackgroundUsageCollector,
  buildCodexOtelLaunchArgs,
  parseCodexOtelBilling,
  verifyCodexHomeSignature,
  type CodexHomeManifest,
  type CodexHomeOwner
} from "./operations/codex-background-usage.js";
import { createDeepSeekProxyHandler, DEEPSEEK_PROXY_PATH } from "./deepseek-request-proxy.js";
import { createIntegrationCenterRouter } from "./integrations/center/router.js";
import { createIntegrationCenterService, type IntegrationCenterDb } from "./integrations/center/service.js";
import { createActionConnectorRuntimeRouter } from "./integrations/action-connector/routes.js";
import { DurableActionConnectorToolBridge } from "./integrations/action-connector/proactive/durable-tool-bridge.js";
import { ProactiveLeaseService } from "./integrations/action-connector/proactive/lease-service.js";
import { ProactiveActionConnectorService } from "./integrations/action-connector/proactive/service.js";
import type { ConnectorIdentity } from "./integrations/action-connector/client.js";
import type { ActionConnectorCodexRunnerInput } from "./integrations/action-connector/runtime.js";
import { actionConnectorCliSource } from "./integrations/action-connector/cli.js";
import { resolveApiProfile } from "./integrations/action-connector/api-profile.js";
import { actionConnectorRuntimeEnvFromRunConfig } from "./integrations/action-connector/runtime-env.js";
import { buildActionConnectorRuntimePrompt } from "./integrations/action-connector/prompt.js";
import { actionConnectorTurnMessageKey } from "./integrations/action-connector/turn-identity.js";
import { shouldArchiveLegacyProactiveConversation } from "./integrations/action-connector/conversation-retention.js";
import {
  actionConnectorCommentaryEntriesToEvents,
  projectActionConnectorRuntimeEvents
} from "./integrations/action-connector/runtime-events.js";
import { createActionConnectorProvisionRouter } from "./integrations/action-connector/provision-router.js";
import {
  ActionConnectorAttachmentStore,
  type MaterializedActionConnectorAttachment
} from "./integrations/action-connector/attachment-store.js";
import { createCrestRouter, issueCrestProxyTokenLease } from "./integrations/crest/router.js";
import {
  DWS_OFFICIAL_SKILL_NAMES,
  DwsCommandExecutor,
  type DwsUserIdentity
} from "./integrations/dingtalk/dws-executor.js";
import { resolveDwsPortalCapabilities } from "./integrations/dingtalk/dws-capability.js";
import { createDwsRouter, issueDwsProxyTokenLease } from "./integrations/dingtalk/dws-router.js";
import { crestCommentaryEntryToThoughtPayload } from "./integrations/crest/stream-events.js";
import { createOpenAICompatibleRouter } from "./integrations/openai-compatible-router.js";
import { DINGTALK_BOT_CHANNEL, isDingTalkResetCommand, normalizeDingTalkBotConfig } from "./integrations/dingtalk/bot-config.js";
import {
  DingTalkBotStreamService,
  type DingTalkBotHandleResult,
  type DingTalkBotIncomingMessage,
  type DingTalkBotInstance,
  type DingTalkBotStreamingCardReply
} from "./integrations/dingtalk/bot-stream-service.js";
import { DingTalkBotErrorNotifier } from "./integrations/dingtalk/bot-error-notifier.js";
import { createPortalRouter } from "./portal/router.js";
import { PortalRuntimeOptionService, type PortalRuntimeOptionRunProfile } from "./portal/runtime-option-service.js";
import {
  resolvePortalTurnSkillInputs,
  withExplicitSkillMentions
} from "./portal/skill-runtime.js";
import { CodexInstructionReadObserver } from "./codex-skills/instruction-read-observer.js";
import { createSkillCatalogAdminRouter } from "./skill-catalog/router.js";
import { SkillCatalogRepository, type SkillCatalogRepositoryDb } from "./skill-catalog/repository.js";
import { SkillCatalogService } from "./skill-catalog/service.js";
import { DingTalkOrgProvider } from "./org-sync/dingtalk-org-provider.js";
import { AlertEvaluationService } from "./operations/alert-evaluation-service.js";
import { NotificationDispatchService } from "./operations/notification-dispatch-service.js";
import { OrgSyncScheduler } from "./org-sync/org-sync-scheduler.js";
import { HolidayCalendarSync } from "./operations/holiday-calendar-sync.js";
import { OrgSyncService } from "./org-sync/org-sync-service.js";
import { createDingTalkDetailCacheLoader, type DingTalkDetailCacheDb } from "./org-sync/dingtalk-detail-cache.js";
import { resolveWorkspaceAgentsMdContent } from "./agent-mode/workspace-agents-md.js";
import { ResourceAccessLogService } from "./operations/resource-access-log-service.js";
import { QuotaEvaluationService } from "./operations/quota-evaluation-service.js";
import {
  isChatAccessDeniedError,
  SubscriptionEntitlementService
} from "./operations/subscription-entitlement-service.js";
import { UsageIngestionService } from "./operations/usage-ingestion-service.js";
import {
  CodexExecutionService,
  CodexRunProjection,
  type CodexCommentaryEntry,
  type CodexCompletionMemoryInput,
  type CodexRuntimeEventProjection,
  type CodexRunProjectionFinalized,
  type CodexRuntimeTurnTrackerInput
} from "./operations/codex-execution-service.js";
import {
  codexUserInputRequestFromItem,
  codexUserInputRequestToContentPart
} from "./operations/codex-user-input-request.js";
import { ConversationRecordService } from "./operations/conversation-record-service.js";
import { ConversationRecoveryService } from "./operations/conversation-recovery-service.js";
import { ProductFeedbackReplyService } from "./operations/product-feedback-reply-service.js";
import { CustomerExperienceIssueReporter } from "./operations/customer-experience-issue-reporter.js";
import {
  VisibleConversationFailureReporter,
  type VisibleConversationFailureInput
} from "./operations/visible-conversation-failure-reporter.js";
import { UsageLedgerService } from "./operations/usage-ledger-service.js";
import { UsageRecorder } from "./operations/usage-recorder.js";
import { usageResultStatusForTurn } from "./operations/usage-result-status.js";
import { UsageRollupService } from "./operations/usage-rollup-service.js";
import {
  ConversationSecurityReviewScheduler,
  ConversationSecurityReviewService
} from "./security-review/service.js";
import {
  ConversationSecurityReviewRepository
} from "./security-review/repository.js";
import { PermissionService } from "./rbac/permission-service.js";
import { createResourcesAdminRouter } from "./resources/admin-router.js";
import { createModeAdminRouter } from "./resources/mode-admin-router.js";
import { createResourcesPortalRouter } from "./resources/portal-router.js";
import { RuntimeKnowledgeSetService } from "./resources/runtime-knowledge-set-service.js";
import { createPublicBrandAdminRouter } from "./public-brands/admin-router.js";
import { PublicBrandEmailTransportService } from "./public-brands/email-transport.js";
import { createPublicBrandContextMiddleware } from "./public-brands/middleware.js";
import { PublicBrandService } from "./public-brands/service.js";
import { PublicBrandKnowledgeProjectionService } from "./public-brands/knowledge-projection.js";
import type { PublicBrandRecord } from "./public-brands/types.js";
import {
  applyBrandPolicyToUnknown,
  applyBrandTextPolicy,
  brandRuntimePolicyPrompt,
  sanitizeRuntimeEventForBrand
} from "./public-brands/content-policy.js";
import {
  buildIntegrationAgentWorkspacePath,
  buildSharedIntegrationCodexHomeScope,
  buildSharedCodexHomeScope,
  buildUserAgentWorkspacePath,
} from "./runtime-scope-resolver.js";
import { mergeRunConfigPreservingSkillSelection } from "./portal/thread-turn-config.js";
import { FilesystemKnowledgeSetStorage } from "./resources/storage/filesystem-knowledge-set-storage.js";
import { PolicyService } from "./resources/policy-service.js";
import { SystemSettingsRepository } from "./system-settings/repository.js";
import { createDefaultSystemSettingsPayload } from "./system-settings/types.js";
import { AdminEmailNotificationService } from "./notifications/admin-email-notification-service.js";
import { BrandingAssetStorage } from "./system-settings/branding-assets.js";
import {
  resolveBrandPublicBranding,
  resolvePublicBranding,
  resolvePublicPlatformName
} from "./system-settings/public-branding.js";
import {
  createAuthenticatedExternalWebGate,
  createExternalWebSurfaceGate,
  createPublicExternalWebGate,
  ExternalWebAccessService
} from "./external-web-access.js";
import { createSseAbortLifecycle, initSSE, sendSSE } from "./sse.js";
import { SecurityDomainService } from "./security-domains/service.js";
import { createPortalWorkspaceRouter } from "./workspaces/router.js";
import { createLocalBridgeRouter, localBridgeBodyErrorHandler } from "./local-bridge-router.js";
import { bindConnectorRoot, bindLocalRoot, buildLocalRuntime, cancelLocalTask, connectorHostAccess, createHostKey, localBindingForWorkspace, pairConnectorDevice, revokeConnectorDevice, revokeHostKey } from "./local-bridge-service.js";
import { localWorkspaceSnapshot } from "./local-bridge-audit.js";
import { PortalWorkspaceService } from "./workspaces/service.js";
import { LocalFsWorkspaceStorage } from "./workspaces/storage.js";
import { createTrainingCatalogRouter } from "./workspaces/training-catalog-router.js";
import { TrainingCatalogService } from "./workspaces/training-catalog-service.js";
import { TrainingTranslationService } from "./workspaces/training-translation-service.js";
import {
  buildTrainingTranslationPrompt,
  parseTrainingTranslations
} from "./workspaces/training-translation-prompt.js";
import {
  buildThreadPublicShareSnapshot,
  buildThreadPublicShareSnapshotFromLeadMessageIds,
  type ThreadPublicShareSnapshot
} from "./public-share/thread-public-share-snapshot.js";

const app = express();
const runsAdminService = appConfig.serviceRole !== "chat";
const runsChatService = appConfig.serviceRole !== "admin";
// Blue-green chat: each chat slot is one PM2 app; the slot that is not
// serving traffic is stopped except while a deploy hands over between them.
const chatSlot = appConfig.serviceRole === "chat" ? appConfig.chatCluster.slot : undefined;
const chatInstanceId = `${appConfig.serviceRole}${chatSlot ? `-${chatSlot}` : ""}:${process.pid}-${Date.now().toString(36)}`;
const chatCluster = new ChatClusterView({ peerUrls: appConfig.chatCluster.peerUrls, selfPort: appConfig.port });
let chatRetirement: ChatRetirementController | undefined;
const runtime = new CodexRuntime();
const actionConnectorAttachments = new ActionConnectorAttachmentStore(
  path.join(appConfig.sessionWorkspaceRoot, ".action-connector-attachments")
);
type ActiveRuntimeTurn = {
  id: string;
  operation: CodexRuntimeTurnTrackerInput["operation"];
  channel?: string;
  organizationId?: string;
  userId?: string;
  sessionId?: string;
  threadId?: string;
  codexThreadId?: string;
  model?: string;
  hasExternalContext?: boolean;
  startedAt: string;
  startedAtMs: number;
};
const activeRuntimeTurns = new Map<string, ActiveRuntimeTurn>();

function startTrackedRuntimeTurn(input: CodexRuntimeTurnTrackerInput): () => void {
  const id = randomUUID();
  const now = Date.now();
  activeRuntimeTurns.set(id, {
    id,
    operation: input.operation,
    channel: trimOrUndefined(input.channel) ?? "unknown",
    organizationId: trimOrUndefined(input.organizationId),
    userId: trimOrUndefined(input.userId),
    sessionId: trimOrUndefined(input.sessionId),
    threadId: trimOrUndefined(input.threadId),
    codexThreadId: trimOrUndefined(input.codexThreadId),
    model: trimOrUndefined(input.model),
    hasExternalContext: input.hasExternalContext,
    startedAt: new Date(now).toISOString(),
    startedAtMs: now
  });
  return () => {
    activeRuntimeTurns.delete(id);
  };
}

function activeRuntimeTurnStatus() {
  const now = Date.now();
  const turns = Array.from(activeRuntimeTurns.values())
    .sort((left, right) => left.startedAtMs - right.startedAtMs)
    .map((turn) => ({
      id: turn.id,
      operation: turn.operation,
      channel: turn.channel,
      organization_id: turn.organizationId,
      user_id: turn.userId,
      session_id: turn.sessionId,
      thread_id: turn.threadId,
      codex_thread_id: turn.codexThreadId,
      model: turn.model,
      has_external_context: turn.hasExternalContext,
      started_at: turn.startedAt,
      age_ms: Math.max(0, now - turn.startedAtMs)
    }));
  const byChannel = turns.reduce<Record<string, number>>((acc, turn) => {
    const channel = turn.channel || "unknown";
    acc[channel] = (acc[channel] ?? 0) + 1;
    return acc;
  }, {});
  return {
    active_runtime_turns: turns.length,
    active_app_server_turns: isAppServerRuntimeEnabled() ? turns.length : 0,
    runtime_driver: isAppServerRuntimeEnabled() ? "app_server" : "exec",
    by_channel: byChannel,
    turns
  };
}

function hasActiveRuntimeTurnForThread(threadId: string): boolean {
  const normalizedThreadId = trimOrUndefined(threadId);
  if (!normalizedThreadId) return false;
  return Array.from(activeRuntimeTurns.values()).some((turn) => turn.threadId === normalizedThreadId);
}

/** Thread activity reported by the other chat instances; unavailable when one cannot be read. */
async function chatPeerThreadActivity(): Promise<{ available: boolean; items: Record<string, unknown>[] }> {
  const items: Record<string, unknown>[] = [];
  let available = runsChatService;
  for (const status of await chatCluster.statuses()) {
    if (status.state === "unknown") return { available: false, items: [] };
    if (status.state !== "up") continue;
    available = true;
    items.push(...status.activeThreads, ...status.turns);
  }
  return { available, items };
}

function threadIdOf(item: unknown): string | undefined {
  const value = asRecord(item)?.thread_id;
  return trimOrUndefined(typeof value === "string" ? value : undefined);
}

async function isThreadActiveForAdmin(threadId: string): Promise<boolean> {
  if (runsChatService && hasActiveRuntimeTurnForThread(threadId)) return true;
  if (!chatCluster.enabled) return false;
  const peers = await chatPeerThreadActivity();
  return peers.items.some((item) => threadIdOf(item) === threadId);
}

/** Whether a portal task runs on this or another chat instance (blocks binding changes mid-run). */
async function isPortalThreadRunningInCluster(threadId: string): Promise<boolean> {
  if ([...portalActiveChatRuns.values(), ...portalPreflightChatRuns.values()].some((run) => run.threadId === threadId)) return true;
  if (!chatCluster.enabled) return false;
  const peers = await chatPeerThreadActivity();
  return peers.items.some((item) => threadIdOf(item) === threadId);
}

async function activePortalThreadIdsForActor(
  currentUser: CurrentActor
): Promise<{ available: boolean; threadIds: Set<string> }> {
  const statuses: unknown[] = runsChatService ? [...activeThreadStatus()] : [];
  if (chatCluster.enabled) {
    const peers = await chatPeerThreadActivity();
    if (!peers.available) return { available: false, threadIds: new Set() };
    statuses.push(...peers.items);
  } else if (!runsChatService) {
    return { available: false, threadIds: new Set() };
  }

  const threadIds = new Set<string>();
  for (const item of statuses) {
    const record = asRecord(item);
    const threadId = trimOrUndefined(typeof record?.thread_id === "string" ? record.thread_id : undefined);
    const userId = trimOrUndefined(typeof record?.user_id === "string" ? record.user_id : undefined);
    const organizationId = trimOrUndefined(
      typeof record?.organization_id === "string" ? record.organization_id : undefined
    );
    const channel = trimOrUndefined(typeof record?.channel === "string" ? record.channel : undefined);
    if (
      threadId &&
      userId === currentUser.id &&
      organizationId === currentUser.organizationId &&
      channel === "portal"
    ) {
      threadIds.add(threadId);
    }
  }
  return { available: true, threadIds };
}

let codexMemoryEngine: CodexMemoryEngine;
const codexExecution = new CodexExecutionService({
  runtimeTurnTracker: {
    start: startTrackedRuntimeTurn
  },
  runtimeWorkspace: {
    async prepare(workspace) {
      await prepareThreadWorkspaceForTurn(workspace);
      await ensureToolRuntimeEnvDirs(workspace, appConfig.sharedCodexRuntime.runtimeRoot);
    }
  },
  memory: {
    enqueueRun(input) {
      codexMemoryEngine.enqueueRun(input);
    }
  }
});
const nativeCodexSkills = new NativeCodexSkillService(appConfig.codex);
const installedPlugins = new InstalledPluginService({ baseHome: appConfig.codex.baseHome });
const db = getDbClient();
const dwsExecutor = new DwsCommandExecutor(appConfig.dws);
const publicBrands = new PublicBrandService(db);
const publicBrandEmailTransports = new PublicBrandEmailTransportService(db, {
  credentialSecret: appConfig.brandEmailCredentialSecret,
  sharedTransport: appConfig.authEmail
});
const userWorkspaceStorage = new LocalFsWorkspaceStorage(appConfig.userWorkspaceStorageRoot);
const portalWorkspaces = new PortalWorkspaceService(db, userWorkspaceStorage, async (thread) => {
  if (thread.workspace && shouldRemoveWorkspaceOnThreadHardDelete(thread.id, thread.workspace)) {
    await fs.rm(thread.workspace, { recursive: true, force: true });
  }
  await fs.rm(getThreadUploadTempDir(thread.id), { recursive: true, force: true });
});
const securityDomains = new SecurityDomainService(db);
const sessions = new SessionRepository(db as unknown as SessionRepositoryDb, appConfig.sessionTtlMs);
const threads = new ThreadRepository(db as unknown as ThreadRepositoryDb);
const threadReadStates = new ThreadReadStateRepository(db as unknown as ThreadReadStateRepositoryDb);
const portalSteerEvents = new PortalSteerEventRepository(db as unknown as PortalSteerEventRepositoryDb);
const portalSendFailures = new PortalSendFailureRepository(db as unknown as PortalSendFailureRepositoryDb);
const recordPortalSendFailure = createPortalSendFailureRecorder({ store: portalSendFailures });
const organizations = new OrganizationRepository(db as unknown as OrganizationRepositoryDb);
const organizationMemberships = new OrganizationMembershipRepository(db as unknown as OrganizationMembershipRepositoryDb);
const authIdentities = new AuthIdentityRepository(db as unknown as AuthIdentityRepositoryDb);
const crestDelegationCredentials = new CrestDelegationCredentialRepository(db as unknown as CrestDelegationCredentialRepositoryDb);
const organizationInvites = new OrganizationInviteRepository(db as unknown as OrganizationInviteRepositoryDb);
const loginChallenges = new LoginChallengeRepository(db as unknown as LoginChallengeRepositoryDb);
const users = new UserRepository(db as unknown as UserRepositoryDb);
const roles = new RoleRepository(db as unknown as RoleRepositoryDb);
const permissions = new PermissionRepository(db as unknown as PermissionRepositoryDb);
const userRoles = new UserRoleRepository(db as unknown as UserRoleRepositoryDb);
const rolePermissions = new RolePermissionRepository(db as unknown as RolePermissionRepositoryDb);
const adminAuditLogs = new AdminAuditLogRepository(db as unknown as AdminAuditLogRepositoryDb);
const productFeedback = new ProductFeedbackRepository(db as unknown as ProductFeedbackRepositoryDb);
const aiResponseReviews = new AiResponseReviewRepository(db as unknown as AiResponseReviewRepositoryDb);
const alertRules = new AlertRuleRepository(db as unknown as AlertRuleRepositoryDb);
const alertEvents = new AlertEventRepository(db as unknown as AlertEventRepositoryDb);
const departmentMemberships = new DepartmentMembershipRepository(db as unknown as DepartmentMembershipRepositoryDb);
const departments = new DepartmentRepository(db as unknown as DepartmentRepositoryDb);
const notificationRecords = new NotificationRecordRepository(db as unknown as NotificationRecordRepositoryDb);
const conversationSecurityReviews = new ConversationSecurityReviewRepository(db as never);
const syncJobs = new SyncJobRepository(db as unknown as SyncJobRepositoryDb);
const broadcasts = new BroadcastRepository(db as unknown as BroadcastRepositoryDb);
const resourceAccessLogRepository = new ResourceAccessLogRepository(db as unknown as ResourceAccessLogRepositoryDb);
const threadPublicShares = new ThreadPublicShareRepository(db as unknown as ThreadPublicShareRepositoryDb);
const threadArtifacts = new ThreadArtifactRepository(db as unknown as ThreadArtifactRepositoryDb);
const threadShares = new ThreadShareRepository(db as unknown as ThreadShareRepositoryDb);
const externalConversationBindings = new ExternalConversationBindingRepository(db as unknown as ExternalConversationBindingRepositoryDb);
const conversationRecords = new ConversationRecordService({
  threads,
  externalConversations: externalConversationBindings
});
const threadComments = new ThreadCommentRepository(db as unknown as ThreadCommentRepositoryDb);
const threadCollaboration = new ThreadCollaborationRepository(db as unknown as ThreadCollaborationRepositoryDb);
const inboxItems = new InboxItemRepository(db as unknown as InboxItemRepositoryDb);
const subscriptionPlans = new SubscriptionPlanRepository(db as never);
const subscriptionGrants = new SubscriptionGrantRepository(db as never);
const accessRequests = new AccessRequestRepository(db as never);
const accessRequestAttachments = new AccessRequestAttachmentRepository(db as never);
const accessRequestReviewers = new AccessRequestReviewerRepository(db as never);
const accessRequestEvents = new AccessRequestEventRepository(db as never);
const accessRequestPolicies = new AccessRequestPolicyRepository(db as never);
const subscriptionDenialLogs = new SubscriptionDenialLogRepository(db as never);
const usageEventRepository = new UsageEventRepository(db as unknown as UsageEventRepositoryDb);
const usageLedger = new UsageLedgerService({ usageEvents: usageEventRepository });
const usageRollupRepository = new UsageRollupRepository(db as unknown as UsageRollupRepositoryDb);
const codexQuotaSnapshotRepository = new CodexQuotaSnapshotRepository(db as unknown as CodexQuotaSnapshotRepositoryDb);
const codexQuotaSnapshotService = new CodexQuotaSnapshotService(codexQuotaSnapshotRepository, {
  codexHome: appConfig.codex.baseHome,
  logger: console
});
const costProfiles = new CostProfileRepository(db as unknown as CostProfileRepositoryDb);
const quotaPolicies = new QuotaPolicyRepository(db as unknown as QuotaPolicyRepositoryDb);
const knowledgeSets = new KnowledgeSetRepository(db as unknown as KnowledgeSetRepositoryDb);
const resourcePolicies = new ResourcePolicyRepository(db as unknown as ResourcePolicyRepositoryDb);
const runProfiles = new RunProfileRepository(db as unknown as RunProfileRepositoryDb);
const skillPackages = new SkillPackageRepository(db as unknown as SkillPackageRepositoryDb);
const agentModes = new AgentModeRepository(db as unknown as AgentModeRepositoryDb);
const codexSkills = new CodexSkillRepository(db as unknown as CodexSkillRepositoryDb);
const systemSettings = new SystemSettingsRepository(db as never);
const externalWebAccess = new ExternalWebAccessService(
  db as never,
  new AdminAuditLogRepository(db as never)
);
const enterpriseContext = new EnterpriseContextService({
  db: db as never,
  getSettings: async () =>
    (await systemSettings.getCurrentPublished())?.payload.enterpriseContext ??
    createDefaultSystemSettingsPayload().enterpriseContext,
  logger: console
});
const skillCatalog = new SkillCatalogService(
  new SkillCatalogRepository(db as unknown as SkillCatalogRepositoryDb),
  {
    nativeSkills: nativeCodexSkills,
    managedSkills: codexSkills,
    plugins: installedPlugins,
    users,
    skillPackages,
    agentModes,
    resourcePolicies
  }
);
const codexSkillService = new CodexSkillService(
  {
    repository: codexSkills,
    skillPackages,
    agentModes,
    resourcePolicies,
    memberDirectory: {
      async listActiveForOrganization(organizationId) {
        const rows = await db.user.findMany({
          where: {
            status: "active",
            organizationMemberships: {
              some: { organizationId, status: "active" }
            }
          },
          select: {
            id: true,
            displayName: true,
            email: true
          },
          orderBy: [{ displayName: "asc" }, { email: "asc" }]
        });
        return rows.map((row) => ({
          userId: row.id,
          ...(row.displayName ? { displayName: row.displayName } : {}),
          ...(row.email ? { email: row.email } : {})
        }));
      }
    },
    skillCatalog
  },
  {
    draftRoot: appConfig.codex.skillDraftRoot,
    publishedSkillsRoot: nativeCodexSkills.getSkillsRoot()
  }
);
const codexProviders = new ManagedCodexProviderResolver({
  integrations: {
    async listOpenAICodexInstances(): Promise<ManagedCodexProviderInstance[]> {
      const rows = await db.integrationInstance.findMany({
        where: { type: "openai_codex" },
        orderBy: { createdAt: "asc" }
      });
      return await Promise.all(
        rows.map(async (row) => {
          const [configRow, secretRow] = await Promise.all([
            db.integrationInstanceConfig.findUnique({ where: { integrationInstanceId: row.id } }),
            db.integrationInstanceSecret.findUnique({ where: { integrationInstanceId: row.id } })
          ]);
          return {
            id: row.id,
            slug: row.slug,
            status: row.status,
            updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : String(row.updatedAt ?? ""),
            config: asRecord(configRow?.config) ?? undefined,
            secretState: asRecord(secretRow?.secretState) ?? undefined
          };
        })
      );
    }
  },
  systemSettings
});
codexMemoryEngine = new CodexMemoryEngine({
  getSettings: async () =>
    (await codexProviders.getPublishedSystemSettings())?.payload.codexMemory ??
    createDefaultSystemSettingsPayload().codexMemory,
  sessionHomeRoot: appConfig.codex.sessionHomeRoot,
  logger: console
});
const dingtalkClient = createDingTalkClient(appConfig.dingtalk);
const zendeskSettingsStore = new ZendeskSettingsStore();

const CODEX_MEMORY_LLM_INTEGRATION_TYPE = "codex_memory_llm";
const CODEX_MEMORY_LLM_INTEGRATION_SLUG = "default";

async function findCodexMemoryLlmIntegrationInstance(): Promise<{ id: string } | undefined> {
  return (await db.integrationInstance.findFirst({
    where: {
      type: CODEX_MEMORY_LLM_INTEGRATION_TYPE,
      slug: CODEX_MEMORY_LLM_INTEGRATION_SLUG
    },
    select: { id: true }
  })) ?? undefined;
}

async function ensureCodexMemoryLlmIntegrationInstance(): Promise<{ id: string }> {
  return await db.integrationInstance.upsert({
    where: {
      type_slug: {
        type: CODEX_MEMORY_LLM_INTEGRATION_TYPE,
        slug: CODEX_MEMORY_LLM_INTEGRATION_SLUG
      }
    },
    create: {
      type: CODEX_MEMORY_LLM_INTEGRATION_TYPE,
      slug: CODEX_MEMORY_LLM_INTEGRATION_SLUG,
      name: "Codex Memory LLM Provider",
      description: "System-level LLM credentials for Agent Studio memory generation.",
      status: "active",
      isSystemSingleton: true
    },
    update: {
      name: "Codex Memory LLM Provider",
      status: "active",
      isSystemSingleton: true
    },
    select: { id: true }
  });
}

async function getCodexMemoryLlmSecretState(): Promise<{ apiKey?: string }> {
  const instance = await findCodexMemoryLlmIntegrationInstance();
  if (!instance) return {};
  const secretRow = await db.integrationInstanceSecret.findUnique({
    where: { integrationInstanceId: instance.id }
  });
  const secret = asRecord(secretRow?.secretState);
  return {
    apiKey: asString(secret?.apiKey)
  };
}

async function getCodexMemoryLlmSecretStatus(): Promise<{ hasApiKey: boolean; rotatedAt?: string; updatedAt?: string }> {
  const instance = await findCodexMemoryLlmIntegrationInstance();
  if (!instance) return { hasApiKey: false };
  const secretRow = await db.integrationInstanceSecret.findUnique({
    where: { integrationInstanceId: instance.id }
  });
  const secret = asRecord(secretRow?.secretState);
  return {
    hasApiKey: Boolean(asString(secret?.apiKey)),
    rotatedAt: secretRow?.rotatedAt instanceof Date ? secretRow.rotatedAt.toISOString() : undefined,
    updatedAt: secretRow?.updatedAt instanceof Date ? secretRow.updatedAt.toISOString() : undefined
  };
}

async function updateCodexMemoryLlmSecret(input: {
  apiKey?: string;
  clearApiKey?: boolean;
  currentUserId?: string;
}): Promise<{ hasApiKey: boolean; rotatedAt?: string; updatedAt?: string }> {
  const apiKey = trimOrUndefined(input.apiKey);
  if (!apiKey && !input.clearApiKey) {
    return await getCodexMemoryLlmSecretStatus();
  }
  const instance = await ensureCodexMemoryLlmIntegrationInstance();
  if (input.clearApiKey) {
    await db.integrationInstanceSecret.upsert({
      where: { integrationInstanceId: instance.id },
      create: {
        integrationInstanceId: instance.id,
        hasSecrets: false,
        secretState: {},
        rotatedAt: new Date(),
        rotatedByUserId: trimOrUndefined(input.currentUserId) ?? null
      },
      update: {
        hasSecrets: false,
        secretState: {},
        rotatedAt: new Date(),
        rotatedByUserId: trimOrUndefined(input.currentUserId) ?? null
      }
    });
    return await getCodexMemoryLlmSecretStatus();
  }
  await db.integrationInstanceSecret.upsert({
    where: { integrationInstanceId: instance.id },
    create: {
      integrationInstanceId: instance.id,
      hasSecrets: true,
      secretState: { apiKey },
      rotatedAt: new Date(),
      rotatedByUserId: trimOrUndefined(input.currentUserId) ?? null
    },
    update: {
      hasSecrets: true,
      secretState: { apiKey },
      rotatedAt: new Date(),
      rotatedByUserId: trimOrUndefined(input.currentUserId) ?? null
    }
  });
  return await getCodexMemoryLlmSecretStatus();
}

async function resolveActiveDingTalkWorkNoticeConfig(): Promise<DingTalkConfig> {
  const instance = await db.integrationInstance.findFirst({
    where: {
      type: "dingtalk",
      status: "active"
    },
    orderBy: { updatedAt: "desc" }
  });
  if (!instance) return appConfig.dingtalk;

  const [configRow, secretRow] = await Promise.all([
    db.integrationInstanceConfig.findUnique({ where: { integrationInstanceId: instance.id } }),
    db.integrationInstanceSecret.findUnique({ where: { integrationInstanceId: instance.id } })
  ]);
  const config = asRecord(configRow?.config) ?? {};
  const secret = asRecord(secretRow?.secretState) ?? {};
  const alertUserIds = asStringArray(config.alertUserIds);

  return {
    ...appConfig.dingtalk,
    clientId: asString(config.clientId) ?? appConfig.dingtalk.clientId,
    clientSecret: asString(secret.clientSecret) ?? appConfig.dingtalk.clientSecret,
    redirectUri: asString(config.redirectUri) ?? appConfig.dingtalk.redirectUri,
    scope: asString(config.scope) ?? appConfig.dingtalk.scope,
    apiBaseUrl: asString(config.apiBaseUrl),
    alertAgentId: asString(config.alertAgentId) ?? appConfig.dingtalk.alertAgentId,
    alertUserIds: alertUserIds.length ? alertUserIds : appConfig.dingtalk.alertUserIds
  };
}

async function createActiveDingTalkClient(): Promise<DingTalkClient> {
  return createDingTalkClient(await resolveActiveDingTalkWorkNoticeConfig());
}

async function sendActiveDingTalkWorkNotice(input: { userIds?: string[]; message: string }): Promise<void> {
  const client = await createActiveDingTalkClient();
  if (!client.sendWorkNotice) {
    throw new Error("DingTalk work notice sender is not available");
  }
  return client.sendWorkNotice(input);
}

const defaultAuthEmailSender = createAuthEmailSender(appConfig.authEmail);
const authEmailSender = createBrandAwareEmailSender(
  defaultAuthEmailSender,
  (publicBrandId) => publicBrandEmailTransports.resolveDedicatedTransport(publicBrandId)
);
async function findActiveInternalUsersForNotifications() {
  const rows = await db.user.findMany({
    where: {
      status: "active",
      userType: "internal_employee",
      email: { not: null }
    },
    orderBy: [{ role: "asc" }, { createdAt: "asc" }]
  });
  return rows
    .filter((row) => row.email)
    .map((row) => ({
      id: row.id,
      email: String(row.email).trim().toLowerCase(),
      displayName: typeof row.displayName === "string" ? row.displayName.trim() || undefined : undefined,
      role: typeof row.role === "string" ? row.role : "employee",
      userType: typeof row.userType === "string" ? row.userType : "internal_employee"
    }));
}
async function findActiveBrandEmployeesForAccessReview() {
  const rows = await db.organizationMembership.findMany({
    where: {
      membershipType: BRAND_EMPLOYEE_MEMBERSHIP_TYPE,
      status: "active",
      organization: { status: "active", publicBrandId: { not: null } },
      user: { status: "active", email: { not: null } }
    },
    include: { user: true, organization: true }
  });
  return rows
    .filter((row) => row.user.email && row.organization.publicBrandId)
    .map((row) => ({
      id: row.user.id,
      email: String(row.user.email).trim().toLowerCase(),
      displayName: typeof row.user.displayName === "string" ? row.user.displayName.trim() || undefined : undefined,
      role: typeof row.user.role === "string" ? row.user.role : "employee",
      userType: typeof row.user.userType === "string" ? row.user.userType : "external_user",
      publicBrandId: String(row.organization.publicBrandId)
    }));
}
const adminEmailNotifications = new AdminEmailNotificationService({
  settings: systemSettings,
  notifications: notificationRecords,
  emailSender: authEmailSender,
  findInternalUsers: findActiveInternalUsersForNotifications
});
const billingService = new BillingService({
  db,
  config: appConfig.billing,
  emailSender: authEmailSender,
  notifications: notificationRecords,
  resolveBrandName: () => resolvePublicPlatformName(systemSettings),
  resolveOrganizationBrand: async (organizationId) => {
    const brand = await publicBrands.getForOrganization(organizationId);
    return brand
      ? {
          platformName: brand.platformName,
          id: brand.id,
          billingPortalUrl: brand.billingPortalUrl,
          subscriptionPlanIds: brand.subscriptionPlanIds,
          emailFromName: brand.emailFromName,
          emailFromAddress: brand.emailFromAddress,
          emailReplyTo: brand.emailReplyTo,
          supportEmail: brand.supportEmail,
          emailSenderVerified: brand.emailSenderVerified
        }
      : undefined;
  }
});
const conversationRecovery = new ConversationRecoveryService({
  db: db as never,
  emailSender: authEmailSender,
  notifications: notificationRecords,
  billing: billingService,
  resolveBrandName: () => resolvePublicPlatformName(systemSettings),
  resolvePortalUrl: () => appConfig.serviceRecoveryPortalUrl || appConfig.appBaseUrl,
  resolveOrganizationBrand: async (organizationId) => publicBrands.getForOrganization(organizationId)
});
const productFeedbackReply = new ProductFeedbackReplyService({
  feedback: productFeedback,
  notifications: notificationRecords,
  emailSender: authEmailSender,
  resolveBrandName: () => resolvePublicPlatformName(systemSettings),
  resolvePortalUrl: () => appConfig.serviceRecoveryPortalUrl || appConfig.appBaseUrl,
  resolveOrganizationBrand: async (organizationId) => publicBrands.getForOrganization(organizationId)
});
const customerExperienceIssues = new CustomerExperienceIssueReporter({
  recovery: conversationRecovery,
  notifications: notificationRecords,
  sendWorkNotice: sendActiveDingTalkWorkNotice,
  listSuperAdminDingTalkUserIds,
  resolveUserIdentity: async (userId) => {
    const user = await users.getById(userId);
    if (!user) return undefined;
    return {
      displayName: user.displayName,
      email: user.email
    };
  },
  logger: console
});
const serviceHealthAlerts = new ServiceHealthAlertReporter({
  notifications: notificationRecords,
  sendWorkNotice: sendActiveDingTalkWorkNotice,
  listSuperAdminDingTalkUserIds,
  logger: console
});
const visibleConversationFailureReporter = new VisibleConversationFailureReporter({
  issues: customerExperienceIssues
});
const purchaseProofStorage = new PurchaseProofStorage(appConfig.accessRequestUploadRoot);
const accessRequestService = createAccessRequestService({
  requests: accessRequests,
  attachments: accessRequestAttachments,
  purchaseProofStorage,
  reviewers: accessRequestReviewers,
  events: accessRequestEvents,
  users,
  organizations,
  memberships: organizationMemberships,
  invites: organizationInvites,
  subscriptionPlans,
  subscriptionGrants,
  policies: accessRequestPolicies,
  emailSender: authEmailSender,
  adminNotifier: adminEmailNotifications,
  appBaseUrl: appConfig.appBaseUrl,
  accessRequestConfig: appConfig.accessRequests,
  publicBrands,
  findInternalUsers: findActiveInternalUsersForNotifications,
  findBrandEmployees: findActiveBrandEmployeesForAccessReview
});
const knowledgeSetStorage = new FilesystemKnowledgeSetStorage(appConfig.knowledgeSetStorageRoot);
publicBrands.setProjectionService(new PublicBrandKnowledgeProjectionService(db, knowledgeSetStorage));
const usageRollups = new UsageRollupService({
  usageEvents: usageEventRepository,
  rollups: usageRollupRepository
});
const usageRollupRebuilds = new Map<string, Promise<void>>();

function toUsageRollupDateKey(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return new Date().toISOString().slice(0, 10);
  return date.toISOString().slice(0, 10);
}

async function rebuildUsageRollupForEvent(event: {
  organizationId?: string;
  createdAt: string;
}): Promise<void> {
  const rollupDate = toUsageRollupDateKey(event.createdAt);
  const organizationId = trimOrUndefined(event.organizationId) ?? null;
  const key = `${organizationId ?? "global"}:${rollupDate}`;
  const previous = usageRollupRebuilds.get(key) ?? Promise.resolve();
  const next = previous
    .catch(() => undefined)
    .then(async () => {
      await usageRollups.rebuildDaily({
        rollupDate,
        organizationId
      });
    });
  usageRollupRebuilds.set(key, next);
  try {
    await next;
  } finally {
    if (usageRollupRebuilds.get(key) === next) {
      usageRollupRebuilds.delete(key);
    }
  }
}

const usageIngestion = new UsageIngestionService({
  usageEvents: usageEventRepository,
  costProfiles,
  afterRecord: rebuildUsageRollupForEvent
});
const usageRecorder = new UsageRecorder({ usageIngestion });
const integrationInstancesForUsage = new IntegrationInstanceRepository(db as unknown as IntegrationInstanceRepositoryDb);
/**
 * Codex native memory work (stage-1 extraction, consolidation) bills the provider outside any user turn
 * and never reaches a rollout, so it never reaches recordCodexUsage. Its token counts arrive per response
 * via OTEL; recordDirectUsage is used because there is no RuntimeUsageSnapshot or turn to diff against.
 */
const codexBackgroundUsage = runsChatService
  ? new CodexBackgroundUsageCollector({
      recordDirectUsage: (input) => usageRecorder.recordDirectUsage(input),
      resolveOwner: resolveCodexHomeOwner,
      isKnownThread: async (codexThreadId) => {
        const [thread, ticket] = await Promise.all([
          db.thread.findFirst({ where: { codexThreadId }, select: { id: true } }),
          db.zendeskTicketBinding.findFirst({ where: { codexThreadId }, select: { id: true } })
        ]);
        return Boolean(thread || ticket);
      },
      logger: console
    })
  : undefined;
const codexOtelSecret = randomBytes(32).toString("hex");
if (codexBackgroundUsage) {
  configureCodexAppServerTelemetry((codexHome, billing) =>
    buildCodexOtelLaunchArgs({ endpoint: `http://127.0.0.1:${appConfig.port}${CODEX_OTEL_PATH}`, secret: codexOtelSecret, codexHome, billing })
  );
}

async function resolveCodexHomeOwner(manifest: CodexHomeManifest | undefined): Promise<CodexHomeOwner | undefined> {
  if (manifest?.scope === "user_agent" && manifest.organizationKey) {
    const organization =
      (await organizations.getBySlug(manifest.organizationKey).catch(() => undefined)) ??
      (await organizations.getById(manifest.organizationKey).catch(() => undefined));
    return { scope: "user_agent", organizationId: organization?.id, userId: manifest.userId };
  }
  if (manifest?.scope === "integration_agent" && manifest.integrationInstanceId) {
    const instance = await integrationInstancesForUsage.getInstance(manifest.integrationInstanceId).catch(() => null);
    return { scope: "integration_agent", organizationId: instance?.organizationId, integrationInstanceId: manifest.integrationInstanceId };
  }
  return manifest?.scope ? { scope: manifest.scope } : undefined;
}
const trainingTranslations = new TrainingTranslationService(db, async (input) => {
  const providerSnapshot = await codexProviders.resolveActiveProviderSnapshot();
  const model = providerSnapshot.config.defaultModel;
  const runtime = createRuntimeForProviderSnapshot(providerSnapshot);
  const workspace = path.join(appConfig.sessionWorkspaceRoot, ".training-translation");
  try {
    await fs.mkdir(workspace, { recursive: true });
    const runtimeThread = await runtime.startThreadWithOptions({
      model,
      reasoningEffort: "low",
      workspace,
      codexRunConfig: {
        sandboxMode: "read-only",
        approvalPolicy: "never",
        networkAccessEnabled: false,
        webSearchMode: "disabled",
        additionalDirectories: []
      }
    });
    const result = await codexExecution.collectFromRuntime({
      runtime,
      thread: runtimeThread,
      prompt: buildTrainingTranslationPrompt(input.texts, input.purpose),
      workspace
    });
    await usageRecorder.recordCodexUsage({
      organizationId: input.organizationId,
      model,
      featureType: "training_translation",
      usage: result.usage,
      codexThreadId: result.usage?.codexThreadId,
      resultStatus: "success",
      metadata: {
        source: "portal_training_translation",
        provider: providerSnapshot.kind,
        purpose: input.purpose,
        textCount: input.texts.length
      }
    });
    return parseTrainingTranslations(result.answer, input.texts.length);
  } catch (error) {
    await usageRecorder.recordCodexUsage({
      organizationId: input.organizationId,
      model,
      featureType: "training_translation",
      resultStatus: "failed",
      metadata: {
        source: "portal_training_translation",
        provider: providerSnapshot.kind,
        purpose: input.purpose,
        textCount: input.texts.length
      }
    }).catch(() => undefined);
    throw error;
  }
});
const trainingCatalog = new TrainingCatalogService(
  db,
  portalWorkspaces,
  appConfig.portalTraining,
  trainingTranslations
);
const conversationSecurityReview = new ConversationSecurityReviewService({
  db,
  reviews: conversationSecurityReviews,
  systemSettings,
  providerSnapshot: () => codexProviders.resolveActiveProviderSnapshot(),
  runCodexReview: async (input) => {
    const providerSnapshot = await codexProviders.resolveActiveProviderSnapshot();
    const reviewRuntime = createRuntimeForProviderSnapshot(providerSnapshot);
    const model = input.model ?? providerSnapshot.config.defaultModel;
    const workspace = path.join(appConfig.sessionWorkspaceRoot, ".conversation-security-review");
    try {
      await fs.mkdir(workspace, { recursive: true });
      const runtimeThread = await reviewRuntime.startThreadWithOptions({
        model,
        reasoningEffort: input.reasoningEffort,
        workspace,
        codexRunConfig: {
          sandboxMode: "read-only",
          approvalPolicy: "never",
          networkAccessEnabled: false,
          webSearchMode: "disabled",
          additionalDirectories: []
        }
      });
      const result = await codexExecution.collectFromRuntime({
        runtime: reviewRuntime,
        thread: runtimeThread,
        prompt: input.prompt,
        workspace
      });
      await usageRecorder.recordCodexUsage({
        organizationId: input.review.organizationId,
        userId: input.review.userId,
        threadId: input.review.threadId,
        model,
        featureType: "security_review",
        usage: result.usage,
        codexThreadId: result.usage?.codexThreadId,
        resultStatus: "success",
        metadata: {
          source: "conversation_security_review",
          reviewId: input.review.id,
          provider: providerSnapshot.kind,
          engine: "codex_runtime"
        }
      });
      return {
        text: result.answer,
        provider: `codex_runtime:${providerSnapshot.kind}`,
        model,
        codexUsage: result.usage
      };
    } catch (error) {
      await usageRecorder.recordCodexUsage({
        organizationId: input.review.organizationId,
        userId: input.review.userId,
        threadId: input.review.threadId,
        model,
        featureType: "security_review",
        resultStatus: "failed",
        metadata: {
          source: "conversation_security_review",
          reviewId: input.review.id,
          provider: providerSnapshot.kind,
          engine: "codex_runtime"
        }
      }).catch(() => undefined);
      throw error;
    }
  },
  usageRecorder,
  alertEvents,
  notifyDingTalk: async (input) => {
    const notification = await notificationRecords.create({
      organizationId: input.review.organizationId,
      channelType: "dingtalk",
      targetRef: input.event.id,
      eventType: "conversation_security_review",
      status: "pending",
      payload: {
        alertEventId: input.event.id,
        reviewId: input.review.id,
        threadId: input.review.threadId,
        recipientUserIds: input.recipientDingTalkUserIds
      }
    });
    try {
      await sendActiveDingTalkWorkNotice({
        userIds: input.recipientDingTalkUserIds,
        message: input.message
      });
      await notificationRecords.update({
        id: notification.id,
        changes: { status: "sent", errorMessage: null }
      });
      return true;
    } catch (error) {
      await notificationRecords.update({
        id: notification.id,
        changes: {
          status: "failed",
          errorMessage: error instanceof Error ? error.message : "DingTalk notification failed"
        }
      });
      return false;
    }
  },
  logger: console
});
const conversationSecurityReviewScheduler = new ConversationSecurityReviewScheduler(conversationSecurityReview);

async function resolveZendeskDingTalkMentionTarget(input: {
  zendeskUser?: ZendeskRequesterPayload;
  settings: ZendeskIntegrationSettings;
  fallbackUserIds?: string[];
  fallbackDetail?: string;
}): Promise<{ userIds: string[]; label?: string; detail?: string } | undefined> {
  const email = trimOrUndefined(input.zendeskUser?.email)?.toLowerCase();
  const fallbackLabel = trimOrUndefined(input.zendeskUser?.name) || email;
  if (!input.zendeskUser) {
    const configuredUserIds = input.fallbackUserIds ?? input.settings.dingtalkNotificationFallbackUserIds;
    const fallbackUserIds = Array.from(new Set(configuredUserIds.map((item) => item.trim()).filter(Boolean)));
    if (fallbackUserIds.length === 0) return undefined;
    const rows = await db.user.findMany({
      where: {
        dingtalkUserId: { in: fallbackUserIds },
        status: "active"
      },
      orderBy: { createdAt: "asc" }
    });
    const matchedIds = new Set(rows.map((row) => trimOrUndefined(row.dingtalkUserId)).filter((item): item is string => Boolean(item)));
    const labels = rows
      .map((row) => trimOrUndefined(row.displayName) || trimOrUndefined(row.email) || trimOrUndefined(row.dingtalkUserId))
      .filter((item): item is string => Boolean(item));
    const missingCount = fallbackUserIds.filter((id) => !matchedIds.has(id)).length;
    const detail =
      trimOrUndefined(input.fallbackDetail) ||
      (missingCount > 0
        ? `Using ${fallbackUserIds.length} fallback DingTalk user(s); ${missingCount} not found in active Agent Studio users.`
        : `Using ${fallbackUserIds.length} fallback DingTalk user(s).`);
    return {
      userIds: fallbackUserIds,
      label: labels.length ? labels.join(", ") : "Support team",
      detail:
        trimOrUndefined(input.fallbackDetail) && missingCount > 0
          ? `${detail} ${missingCount} not found in active Agent Studio users.`
          : detail
    };
  }
  if (!email) {
    return fallbackLabel ? { userIds: [], label: fallbackLabel, detail: "Zendesk assignee has no email." } : undefined;
  }
  const row = await db.user.findFirst({
    where: {
      email,
      status: "active"
    },
    orderBy: { createdAt: "asc" }
  });
  const dingtalkUserId = trimOrUndefined(row?.dingtalkUserId);
  const label = trimOrUndefined(row?.displayName) || fallbackLabel || email;
  return {
    userIds: dingtalkUserId ? [dingtalkUserId] : [],
    label,
    detail: dingtalkUserId
      ? `Matched Zendesk user email ${email} to DingTalk user.`
      : `No active Agent Studio DingTalk user was found for ${email}.`
  };
}

function zendeskReviewUserDisplay(user: ZendeskRequesterPayload | undefined, fallback = "Unassigned"): string {
  if (!user) return fallback;
  const name = trimOrUndefined(user.name);
  const email = trimOrUndefined(user.email);
  if (name && email) return `${name} <${email}>`;
  return name || email || fallback;
}

function zendeskReviewResultLabel(input: { decision: ZendeskAgentDecision["decision"]; publicReply: boolean }): string {
  if (input.publicReply) return "Public reply";
  if (input.decision === "handoff") return "Human handoff note";
  return "Internal note";
}

function buildAiResponseReviewUrl(baseUrl: string, reviewId: string): string {
  const base = trimOrUndefined(baseUrl)?.replace(/\/+$/, "");
  if (!base) return "";
  return `${base}/review/ai-response/${encodeURIComponent(reviewId)}`;
}

function aiResponseReviewAdminUrl(baseUrl: string, ticketId: string): string {
  const base = trimOrUndefined(baseUrl)?.replace(/\/+$/, "");
  if (!base) return "";
  return `${base}/#admin/conversations?mode=ai_reviews&query=${encodeURIComponent(ticketId)}`;
}

function aiResponseReviewDueAt(settings: ZendeskIntegrationSettings): Date {
  const dueHours = Math.max(1, Math.min(168, Math.floor(Number(settings.dingtalkReviewDueHours) || 24)));
  return new Date(Date.now() + dueHours * 60 * 60 * 1000);
}

function aiResponseReviewTodoSourceId(reviewId: string): string {
  return `agent-studio-ai-review-${reviewId}`;
}

function aiResponseReviewTodoSubject(input: { ticketId: string; subject?: string }): string {
  const suffix = trimOrUndefined(input.subject);
  const base = `Review Zendesk #${input.ticketId} AI response`;
  if (!suffix) return base;
  const full = `${base}: ${suffix}`;
  return full.length > 120 ? `${full.slice(0, 117).trimEnd()}...` : full;
}

function aiResponseReviewTodoDescription(input: {
  ticketUrl?: string;
  reviewUrl?: string;
  resultLabel: string;
  dueAt: Date;
}): string {
  return [
    `Result: ${input.resultLabel}`,
    `Due: ${input.dueAt.toISOString()}`,
    input.reviewUrl ? `Review link: ${input.reviewUrl}` : undefined,
    input.ticketUrl ? `Zendesk ticket: ${input.ticketUrl}` : undefined
  ]
    .filter((item): item is string => Boolean(item))
    .join("\n");
}

async function createDingTalkAiResponseReviewTodo(input: {
  review: AiResponseReviewRecord;
  reviewerUnionId?: string | null;
  ticketId: string;
  ticketSubject?: string;
  ticketUrl?: string;
  resultLabel: string;
  dueAt: Date;
}): Promise<AiResponseReviewRecord> {
  const unionId = trimOrUndefined(input.reviewerUnionId ?? undefined);
  const sourceId = aiResponseReviewTodoSourceId(input.review.id);
  if (!unionId) {
    return (
      (await aiResponseReviews.markDingTalkTodoFailed(input.review.id, {
        status: "failed",
        error: "Reviewer does not have a DingTalk unionId; sync or sign in with DingTalk first.",
        sourceId
      })) ?? input.review
    );
  }

  try {
    const client = await createActiveDingTalkClient();
    if (!client.createTodoTask) {
      throw new Error("DingTalk todo task creator is not available");
    }
    const result = await client.createTodoTask({
      unionId,
      sourceId,
      subject: aiResponseReviewTodoSubject({
        ticketId: input.ticketId,
        subject: input.ticketSubject
      }),
      description: aiResponseReviewTodoDescription({
        ticketUrl: input.ticketUrl,
        reviewUrl: input.review.reviewUrl,
        resultLabel: input.resultLabel,
        dueAt: input.dueAt
      }),
      dueTime: input.dueAt.getTime(),
      detailUrl: input.review.reviewUrl
        ? {
            pcUrl: input.review.reviewUrl,
            appUrl: input.review.reviewUrl
          }
        : undefined,
      priority: 20
    });
    return (
      (await aiResponseReviews.markDingTalkTodoCreated(input.review.id, {
        taskId: result.taskId,
        unionId,
        sourceId: result.sourceId ?? sourceId
      })) ?? input.review
    );
  } catch (error) {
    return (
      (await aiResponseReviews.markDingTalkTodoFailed(input.review.id, {
        status: "failed",
        error: error instanceof Error ? error.message : "DingTalk todo creation failed",
        unionId,
        sourceId
      })) ?? input.review
    );
  }
}

async function completeDingTalkAiResponseReviewTodo(
  review: AiResponseReviewRecord,
  repository: AiResponseReviewRepository
): Promise<AiResponseReviewRecord | null | void> {
  const taskId = trimOrUndefined(review.dingtalkTodoTaskId);
  const unionId = trimOrUndefined(review.dingtalkTodoUnionId);
  if (!taskId || !unionId || review.dingtalkTodoStatus === "completed") {
    return review;
  }

  try {
    const client = await createActiveDingTalkClient();
    if (!client.completeTodoTask) {
      throw new Error("DingTalk todo task completer is not available");
    }
    await client.completeTodoTask({
      unionId,
      taskId
    });
    return await repository.markDingTalkTodoCompleted(review.id);
  } catch (error) {
    return await repository.markDingTalkTodoFailed(review.id, {
      status: "complete_failed",
      error: error instanceof Error ? error.message : "DingTalk todo completion failed",
      unionId,
      sourceId: review.dingtalkTodoSourceId
    });
  }
}

async function requestZendeskDingTalkAiReviews(input: {
  settings: ZendeskIntegrationSettings;
  context: ZendeskTicketContext;
  requesterComment: ZendeskCommentPayload;
  instanceId?: string;
  ticketId: string;
  runId: string;
  source: "webhook" | "manual";
  decision: ZendeskAgentDecision;
  action: {
    publicReply: boolean;
    body: string;
    detail: string;
    decision: ZendeskAgentDecision["decision"];
  };
  commentId?: number;
  ticketUrl: string;
  atUserIds: string[];
  mentionLabel?: string;
  auditThreadId?: string;
  assistantMessageExternalId?: string;
  skipExistingReviews?: boolean;
}): Promise<{ reviewCount: number; reviewUrl?: string; reviewSummaryMarkdown: string; detail?: string }> {
  let uniqueDingTalkUserIds = Array.from(
    new Set(input.atUserIds.map((item) => String(item || "").trim()).filter(Boolean))
  );
  if (!uniqueDingTalkUserIds.length) {
    return {
      reviewCount: 0,
      reviewSummaryMarkdown: ""
    };
  }
  if (input.skipExistingReviews) {
    const existingReviews = await aiResponseReviews.listForZendeskRun(input.runId);
    const existingDingTalkUserIds = new Set(
      existingReviews
        .map((review) => trimOrUndefined(review.reviewerDingTalkUserId))
        .filter((item): item is string => Boolean(item))
    );
    uniqueDingTalkUserIds = uniqueDingTalkUserIds.filter((userId) => !existingDingTalkUserIds.has(userId));
    if (!uniqueDingTalkUserIds.length) {
      return {
        reviewCount: 0,
        reviewSummaryMarkdown: "",
        detail: "No missing AI review tasks for the current recipients."
      };
    }
  }

  const usersByDingTalkId = new Map<string, {
    id: string;
    externalId: string | null;
    displayName: string | null;
    email: string | null;
    dingtalkUserId: string | null;
  }>();
  const userRows = await db.user.findMany({
    where: {
      dingtalkUserId: { in: uniqueDingTalkUserIds },
      status: "active"
    },
    select: {
      id: true,
      externalId: true,
      displayName: true,
      email: true,
      dingtalkUserId: true
    }
  });
  for (const row of userRows) {
    const dingtalkUserId = trimOrUndefined(row.dingtalkUserId);
    if (dingtalkUserId) usersByDingTalkId.set(dingtalkUserId, row);
  }

  const baseUrl = trimOrUndefined(input.settings.publicBaseUrl) || trimOrUndefined(appConfig.appBaseUrl) || "";
  const dueAt = aiResponseReviewDueAt(input.settings);
  const resultLabel = zendeskReviewResultLabel({
    decision: input.decision.decision,
    publicReply: input.action.publicReply
  });
  const snapshot = {
    source: input.source,
    ticketId: input.ticketId,
    ticketUrl: input.ticketUrl,
    subject: input.context.ticket.subject,
    requester: zendeskReviewUserDisplay(input.context.ticket.requester, "Unknown requester"),
    assignee: zendeskReviewUserDisplay(input.context.ticket.assignee),
    requesterCommentId: String(input.requesterComment.id),
    zendeskCommentId: input.commentId ? String(input.commentId) : null,
    result: resultLabel,
    decision: input.decision.decision,
    publicReply: input.action.publicReply,
    confidence: input.decision.confidence,
    reasons: input.decision.reasons ?? [],
    publicReplyPreview: input.decision.publicReplyPreview,
    internalNote: input.decision.internalNote,
    zendeskCommentBody: input.action.body
  };

  const reviews = [];
  for (const dingtalkUserId of uniqueDingTalkUserIds) {
    const user = usersByDingTalkId.get(dingtalkUserId);
    const displayName =
      trimOrUndefined(user?.displayName) ||
      trimOrUndefined(user?.email) ||
      dingtalkUserId;
    let review = await aiResponseReviews.upsertRequired({
      source: "zendesk",
      organizationId: undefined,
      integrationInstanceId: input.instanceId,
      threadId: input.auditThreadId,
      assistantMessageExternalId: input.assistantMessageExternalId,
      zendeskRunId: input.runId,
      ticketId: input.ticketId,
      ticketSubject: input.context.ticket.subject,
      ticketUrl: input.ticketUrl,
      zendeskCommentId: input.commentId,
      zendeskRequesterCommentId: input.requesterComment.id,
      reviewerUserId: user?.id,
      reviewerDingTalkUserId: dingtalkUserId,
      reviewerDisplayName: displayName,
      reviewerEmail: trimOrUndefined(user?.email),
      dueAt,
      snapshot
    });
    const reviewUrl = buildAiResponseReviewUrl(baseUrl, review.id);
    if (reviewUrl && review.reviewUrl !== reviewUrl) {
      review = (await aiResponseReviews.updateReviewUrl(review.id, reviewUrl)) ?? review;
    }
    review = await createDingTalkAiResponseReviewTodo({
      review,
      reviewerUnionId: user?.externalId,
      ticketId: input.ticketId,
      ticketSubject: input.context.ticket.subject,
      ticketUrl: input.ticketUrl,
      resultLabel,
      dueAt
    });

    try {
      await sendActiveDingTalkWorkNotice({
        userIds: [dingtalkUserId],
        message: [
          "AI response review required",
          "",
          `Zendesk #${input.ticketId} processed by AI.`,
          `Subject: ${input.context.ticket.subject || "Untitled ticket"}`,
          `Result: ${resultLabel}`,
          `Reviewer: ${displayName}`,
          `Due: ${dueAt.toISOString()}`,
          review.reviewUrl ? `Review link: ${review.reviewUrl}` : "",
          input.ticketUrl ? `Zendesk ticket: ${input.ticketUrl}` : ""
        ]
          .filter(Boolean)
          .join("\n")
      });
      await aiResponseReviews.markNotified(review.id, { status: "sent" });
    } catch (error) {
      await aiResponseReviews.markNotified(review.id, {
        status: "failed",
        error: error instanceof Error ? error.message : "DingTalk work notice failed"
      });
    }
    reviews.push(review);
  }

  const adminUrl = aiResponseReviewAdminUrl(baseUrl, input.ticketId);
  const firstReviewUrl = reviews.find((review) => review.reviewUrl)?.reviewUrl;
  const reviewUrl = firstReviewUrl || adminUrl || undefined;
  return {
    reviewCount: reviews.length,
    reviewUrl,
    reviewSummaryMarkdown: [
      "**AI Review Required**",
      `> ${reviews.length} private review task${reviews.length === 1 ? "" : "s"} created for the @ recipient${reviews.length === 1 ? "" : "s"}.`,
      `> Due: ${dueAt.toISOString()}`,
      adminUrl ? `> Admin tracking: [AI reviews](${adminUrl})` : ""
    ]
      .filter(Boolean)
      .join("\n"),
    detail: [
      `review_count: ${reviews.length}`,
      `due_at: ${dueAt.toISOString()}`,
      adminUrl ? `admin_url: ${adminUrl}` : "",
      firstReviewUrl ? `first_review_url: ${firstReviewUrl}` : ""
    ]
      .filter(Boolean)
      .join("\n")
  };
}

const zendesk = new ZendeskIntegrationService({
  resolveRuntime: async () => createRuntimeForProviderSnapshot(await codexProviders.resolveActiveProviderSnapshot()),
  resolveAgentRuntime: resolveZendeskAgentRuntimeOptions,
  resolveDingTalkMentionTarget: resolveZendeskDingTalkMentionTarget,
  requestDingTalkAiReviews: requestZendeskDingTalkAiReviews,
  conversationAudit: {
    beforeAgentRun: syncZendeskConversationBeforeAgentRun,
    afterAgentRun: syncZendeskConversationAfterAgentRun
  },
  runtimeSession: createZendeskRuntimeSessionBridge(),
  codexExecution,
  getDrainReason: getDeploymentDrainReason,
  ownerInstanceId: chatInstanceId,
  isOwnerAlive: isChatInstanceAlive,
  codexSessionHomeRoot: appConfig.codex.sessionHomeRoot,
  registerGeneratedArtifacts: registerGeneratedArtifactsForRuntimeSession,
  async recordUsage(input) {
    const integration = input.instanceId
      ? await db.integrationInstance.findUnique({ where: { id: input.instanceId } })
      : null;
    const integrationSlug =
      typeof integration?.slug === "string" && integration.slug.trim()
        ? integration.slug.trim()
        : input.instanceId || "legacy";
    await usageRecorder.recordCodexUsage({
      organizationId: integration?.organizationId ?? undefined,
      userId: `zendesk-bot:${input.instanceId || "legacy"}`,
      threadId: input.auditThreadId,
      sessionId: `zendesk:${input.instanceId || "legacy"}:ticket:${input.ticketId}`,
      model: input.runtime.model,
      featureType: "chat",
      // Zendesk runs on the active provider (see resolveRuntime above).
      provider: (await codexProviders.resolveActiveProviderSnapshot()).kind,
      usage: input.usage,
      codexThreadId: input.codexThreadId,
      resultStatus: "success",
      metadata: Object.fromEntries(
        Object.entries({
          source: ZENDESK_CHANNEL,
          actorName: "Zendesk 自动回复",
          integrationInstanceId: input.instanceId,
          integrationSlug,
          ticketId: input.ticketId,
          ticketSubject: input.context.ticket.subject,
          requesterId: input.context.ticket.requesterId,
          requesterName: input.context.ticket.requester?.name,
          requesterEmail: input.context.ticket.requester?.email,
          requesterOrganization: input.context.ticket.requester?.organizationName,
          requesterCountryRegion: input.context.ticket.requester?.countryRegion,
          requesterCommentId: input.requesterComment.id,
          runId: input.runId,
          triggerSource: input.source,
          codexThreadId: input.codexThreadId,
          externalConversationKey: input.externalConversationKey
        }).filter(([, value]) => value !== undefined)
      )
    });
  }
});
const zendeskAiReviewEmailReminderService = new ZendeskAiReviewEmailReminderService({
  reviews: aiResponseReviews,
  notifications: notificationRecords,
  emailSender: authEmailSender,
  listInstances: async () =>
    db.integrationInstance.findMany({
      where: {
        type: "zendesk",
        status: "active"
      },
      select: {
        id: true,
        slug: true,
        name: true,
        organizationId: true
      },
      orderBy: { createdAt: "asc" }
    }),
  resolveSettings: (instanceId) => zendeskSettingsStore.getForInstance(instanceId)
});
const zendeskAiReviewEmailReminderScheduler = new ZendeskAiReviewEmailReminderScheduler(
  zendeskAiReviewEmailReminderService
);
const brandingAssetStorage = new BrandingAssetStorage(appConfig.brandingAssetRoot);
const policyService = new PolicyService(resourcePolicies);
const integrationCenter = createIntegrationCenterService({
  db: db as unknown as IntegrationCenterDb,
  policies: resourcePolicies as never,
  policyService,
  usageLedger,
  zendeskAiReviewEmailReminders: {
    sendManualReminder: (input) => zendeskAiReviewEmailReminderService.sendManualReminder(input)
  },
  zendesk,
  accessResolver: {
    getRoleIdsForUser: async (userId) => (await userRoles.listForUser(userId)).map((assignment) => assignment.roleId),
    getDepartmentIdsForUser: async (userId) => listDepartmentSubjectIdsForUser(userId),
    isPlatformAdmin: async (userId) => {
      const user = await db.user.findUnique({ where: { id: userId }, select: { role: true } });
      return user?.role === "admin" || user?.role === "super_admin";
    }
  }
});
const resourceAccessLogs = new ResourceAccessLogService(resourceAccessLogRepository);
const subscriptionEntitlements = new SubscriptionEntitlementService({
  grants: subscriptionGrants,
  plans: subscriptionPlans,
  usageEvents: usageEventRepository,
  denialLogs: subscriptionDenialLogs
});
const managedRouterRuntime = {
  async startThreadWithOptions(options: {
    model: string;
    reasoningEffort: ReasoningEffort;
    workspace: string;
    codexRunConfig?: Record<string, unknown>;
  }) {
    const snapshot = await codexProviders.resolveActiveProviderSnapshot();
    const providerRuntime = createRuntimeForProviderSnapshot(snapshot);
    return await providerRuntime.startThreadWithOptions(options);
  },
  async *runStreamed(thread: Awaited<ReturnType<CodexRuntime["startThreadWithOptions"]>>, message: string) {
    yield* runtime.runStreamed(thread, message);
  }
};
async function listDingTalkBotStreamInstances(): Promise<DingTalkBotInstance[]> {
  const rows = await db.integrationInstance.findMany({
    where: {
      type: "dingtalk",
      status: "active"
    },
    orderBy: { createdAt: "asc" }
  });
  if (!rows.length) return [];
  const ids = rows.map((row) => row.id);
  const [configRows, secretRows] = await Promise.all([
    db.integrationInstanceConfig.findMany({
      where: { integrationInstanceId: { in: ids } }
    }),
    db.integrationInstanceSecret.findMany({
      where: { integrationInstanceId: { in: ids } }
    })
  ]);
  const configById = new Map(configRows.map((row) => [row.integrationInstanceId, asRecord(row.config) ?? {}] as const));
  const secretById = new Map(secretRows.map((row) => [row.integrationInstanceId, asRecord(row.secretState) ?? {}] as const));
  return rows
    .map((row) => {
      const config = configById.get(row.id) ?? {};
      const secret = secretById.get(row.id) ?? {};
      const clientId = asString(config.clientId);
      const clientSecret = asString(secret.clientSecret);
      const alertUserIds = asStringArray(config.alertUserIds);
      const apiBaseUrl = asString(config.apiBaseUrl) ?? "https://api.dingtalk.com";
      const robot = normalizeDingTalkBotConfig(config);
      return {
        id: row.id,
        slug: row.slug,
        name: row.name,
        status: row.status,
        organizationId: row.organizationId,
        clientId: clientId ?? "",
        clientSecret: clientSecret ?? "",
        redirectUri: asString(config.redirectUri),
        scope: asString(config.scope),
        apiBaseUrl,
        alertAgentId: asString(config.alertAgentId),
        alertUserIds,
        robot
      };
    })
    .filter((instance) => instance.robot.enabled);
}

async function listSuperAdminDingTalkUserIds(): Promise<string[]> {
  const rows = await db.user.findMany({
    where: {
      status: "active",
      role: "super_admin",
      dingtalkUserId: { not: null }
    },
    select: {
      dingtalkUserId: true
    },
    orderBy: { createdAt: "asc" }
  });
  return asStringArray(rows.map((row) => row.dingtalkUserId));
}

async function sendDingTalkBotErrorWorkNotice(input: {
  instance: DingTalkBotInstance;
  userIds: string[];
  message: string;
}): Promise<void> {
  const client = createDingTalkClient({
    ...appConfig.dingtalk,
    clientId: input.instance.clientId || appConfig.dingtalk.clientId,
    clientSecret: input.instance.clientSecret || appConfig.dingtalk.clientSecret,
    redirectUri: input.instance.redirectUri || appConfig.dingtalk.redirectUri,
    scope: input.instance.scope || appConfig.dingtalk.scope,
    apiBaseUrl: input.instance.apiBaseUrl,
    alertAgentId: input.instance.alertAgentId || appConfig.dingtalk.alertAgentId,
    alertUserIds: input.userIds
  });
  if (!client.sendWorkNotice) {
    throw new Error("DingTalk work notice sender is not available");
  }
  await client.sendWorkNotice({
    userIds: input.userIds,
    message: input.message
  });
}
const dingtalkBotStream = new DingTalkBotStreamService({
  listInstances: listDingTalkBotStreamInstances,
  handleMessage: handleDingTalkBotMessage,
  logger: console
});
const dingtalkBotErrorNotifier = new DingTalkBotErrorNotifier({
  notifications: notificationRecords,
  sendWorkNotice: sendDingTalkBotErrorWorkNotice,
  listSuperAdminDingTalkUserIds,
  logger: console
});
const notificationDispatch = new NotificationDispatchService({
  notifications: notificationRecords,
  dingtalk: ({ message }) => {
    if (!dingtalkClient.sendWorkNotice) {
      throw new Error("DingTalk work notice sender is not available");
    }
    return dingtalkClient.sendWorkNotice({ message });
  },
  broadcastDingtalk: ({ recipientUserIds, message }) => {
    if (!dingtalkClient.sendWorkNotice) {
      throw new Error("DingTalk work notice sender is not available");
    }
    return dingtalkClient.sendWorkNotice({
      userIds: recipientUserIds,
      message
    });
  }
});
const alertEvaluation = new AlertEvaluationService({
  alertRules,
  alertEvents,
  notifications: notificationDispatch
});
const quotaEvaluation = new QuotaEvaluationService({
  policies: quotaPolicies,
  rollups: usageRollupRepository
});
const permissionService = new PermissionService({
  roles,
  userRoles,
  rolePermissions
});

function uniqueStrings(values: Array<string | null | undefined>): string[] {
  return [...new Set(values.map((value) => (typeof value === "string" ? value.trim() : "")).filter(Boolean))];
}

async function listDepartmentSubjectIdsForUser(userId: string): Promise<string[]> {
  const departmentIds = await departmentMemberships.listIdsForUser(userId);
  const departmentRows = await Promise.all(
    departmentIds.map((departmentId) => departments.getById(departmentId).catch(() => null))
  );
  return uniqueStrings([
    ...departmentIds,
    ...departmentRows.map((department) => department?.externalId)
  ]);
}

async function listActiveUserIds(): Promise<string[]> {
  const rows = (await (db as unknown as { user: { findMany(args: unknown): Promise<Array<{ id: string }>> } }).user.findMany({
    where: { status: "active" },
    orderBy: { createdAt: "asc" }
  })) as Array<{ id: string }>;
  return uniqueStrings(rows.map((row) => row.id));
}

async function listUserIdsForDepartment(departmentId: string): Promise<string[]> {
  const rows = (await (
    db as unknown as {
      departmentMembership: { findMany(args: unknown): Promise<Array<{ userId: string }>> };
    }
  ).departmentMembership.findMany({
    where: { departmentId: { in: [departmentId] } },
    orderBy: { createdAt: "asc" }
  })) as Array<{ userId: string }>;
  return uniqueStrings(rows.map((row) => row.userId));
}

async function listUserIdsForRole(roleId: string): Promise<string[]> {
  const rows = (await (db as unknown as { userRole: { findMany(args: unknown): Promise<Array<{ userId: string }>> } }).userRole.findMany({
    where: { roleId },
    orderBy: { createdAt: "asc" }
  })) as Array<{ userId: string }>;
  return uniqueStrings(rows.map((row) => row.userId));
}

async function ensureUsersExist(userIds: string[]): Promise<void> {
  for (const userId of uniqueStrings(userIds)) {
    if (!(await users.getById(userId))) {
      throw new Error("user not found");
    }
  }
}

async function hasUserPermission(userId: string, permissionKey: string): Promise<boolean> {
  const user = await users.getById(userId);
  return permissionService.hasPermission({
    userId,
    legacyRole: user?.role,
    permissionKey
  });
}

function createThreadCollaborationAuthorizer(permissionKey: "collaboration.read" | "collaboration.comment" | "collaboration.share" | "collaboration.assign" | "collaboration.capture_mark.write") {
  return {
    canReadThreadCollaboration: async ({ actorUserId }: { actorUserId: string }) =>
      permissionKey === "collaboration.read" ? hasUserPermission(actorUserId, permissionKey) : false,
    canCommentThreadCollaboration: async ({ actorUserId }: { actorUserId: string }) =>
      permissionKey === "collaboration.comment" ? hasUserPermission(actorUserId, permissionKey) : false,
    canManageThreadCollaboration: async ({ actorUserId }: { actorUserId: string }) =>
      permissionKey === "collaboration.share" ||
      permissionKey === "collaboration.assign" ||
      permissionKey === "collaboration.capture_mark.write"
        ? hasUserPermission(actorUserId, permissionKey)
        : false
  };
}

const inboxProjection = new InboxProjectionService({
  inbox: inboxItems,
  alerts: {
    listAllUserIds: listActiveUserIds,
    listUserIdsForDepartment
  }
});
const broadcastAudienceResolver = new BroadcastAudienceResolver(db as never);
const collaborationReadService = new ThreadCollaborationService({
  threads,
  shares: threadShares,
  comments: threadComments,
  collaboration: threadCollaboration,
  inboxProjection,
  directory: {
    listDepartmentIdsForUser: (userId) => listDepartmentSubjectIdsForUser(userId),
    listUserIdsForDepartment,
    ensureUsersExist,
    getSecurityDomainIdForUser: (userId) => securityDomains.getDomainIdForUser(userId)
  },
  authorizer: createThreadCollaborationAuthorizer("collaboration.read")
});
const collaborationCommentService = new ThreadCollaborationService({
  threads,
  shares: threadShares,
  comments: threadComments,
  collaboration: threadCollaboration,
  inboxProjection,
  directory: {
    listDepartmentIdsForUser: (userId) => listDepartmentSubjectIdsForUser(userId),
    listUserIdsForDepartment,
    ensureUsersExist,
    getSecurityDomainIdForUser: (userId) => securityDomains.getDomainIdForUser(userId)
  },
  authorizer: createThreadCollaborationAuthorizer("collaboration.comment")
});
const collaborationShareService = new ThreadCollaborationService({
  threads,
  shares: threadShares,
  comments: threadComments,
  collaboration: threadCollaboration,
  inboxProjection,
  directory: {
    listDepartmentIdsForUser: (userId) => listDepartmentSubjectIdsForUser(userId),
    listUserIdsForDepartment,
    ensureUsersExist,
    getSecurityDomainIdForUser: (userId) => securityDomains.getDomainIdForUser(userId)
  },
  authorizer: createThreadCollaborationAuthorizer("collaboration.share")
});
const collaborationAssignService = new ThreadCollaborationService({
  threads,
  shares: threadShares,
  comments: threadComments,
  collaboration: threadCollaboration,
  inboxProjection,
  directory: {
    listDepartmentIdsForUser: (userId) => listDepartmentSubjectIdsForUser(userId),
    listUserIdsForDepartment,
    ensureUsersExist,
    getSecurityDomainIdForUser: (userId) => securityDomains.getDomainIdForUser(userId)
  },
  authorizer: createThreadCollaborationAuthorizer("collaboration.assign")
});
const collaborationCaptureService = new ThreadCollaborationService({
  threads,
  shares: threadShares,
  comments: threadComments,
  collaboration: threadCollaboration,
  inboxProjection,
  directory: {
    listDepartmentIdsForUser: (userId) => listDepartmentSubjectIdsForUser(userId),
    listUserIdsForDepartment,
    ensureUsersExist,
    getSecurityDomainIdForUser: (userId) => securityDomains.getDomainIdForUser(userId)
  },
  authorizer: createThreadCollaborationAuthorizer("collaboration.capture_mark.write")
});
const broadcastService = new BroadcastService({
  broadcasts,
  inboxProjection,
  recipientDirectory: {
    listAllUserIds: listActiveUserIds,
    listUserIdsForDepartment,
    listUserIdsForRole
  },
  notifications: {
    dispatchBroadcast: ({ broadcast, recipientUserIds }) => notificationDispatch.dispatchBroadcast({ broadcast, recipientUserIds })
  },
  notificationRecords,
  audienceResolver: broadcastAudienceResolver,
  emailSender: authEmailSender,
  getBranding: async () => (await resolvePublicBranding(systemSettings)).branding,
  portalBaseUrl: appConfig.appBaseUrl || appConfig.serviceRecoveryPortalUrl,
  authorizer: {
    canCreateBroadcast: async ({ actorUserId }) => hasUserPermission(actorUserId, "collaboration.broadcast.publish"),
    canUpdateBroadcast: async ({ actorUserId }) => hasUserPermission(actorUserId, "collaboration.broadcast.publish"),
    canPublishBroadcast: async ({ actorUserId }) => hasUserPermission(actorUserId, "collaboration.broadcast.publish")
  }
});

const requirePermission = createRequirePermission(permissionService, {
  resourceAccessLogs,
  listDepartmentIdsForUser: (userId) => listDepartmentSubjectIdsForUser(userId),
  securityAlerts: alertEvaluation,
  countRecentDeniedPermissionsForUser: async (userId, permissionKey) => {
    const rows = await resourceAccessLogRepository.list({
      userId,
      resourceType: "permission",
      resourceId: permissionKey,
      actionType: "deny",
      resultStatus: "denied",
      take: 3
    });
    return rows.length;
  }
});
const portalRuntimeOptions = new PortalRuntimeOptionService({
  modes: agentModes,
  runProfiles,
  skillPackages,
  nativeCodexSkills,
  installedPlugins,
  automaticCapabilities: {
    listForUser: ({ userId, locale }) => resolveDwsPortalCapabilities({
      userId,
      locale,
      isAvailableForUser: canUseDwsForUser
    })
  },
  managedSkills: codexSkills,
  skillCatalog,
  recentSkills: {
    async listRecentSkillIds({ organizationId, userId, take }) {
      const rows = await db.thread.findMany({
        where: {
          userId,
          ...(organizationId ? { organizationId } : {}),
          channel: "portal"
        },
        orderBy: { updatedAt: "desc" },
        take,
        select: { codexRunConfig: true }
      });
      const recent: string[] = [];
      const seen = new Set<string>();
      for (const row of rows) {
        for (const skill of enabledSkillSelectionsFromRunConfig(asRecord(row.codexRunConfig) ?? undefined)) {
          if (seen.has(skill.id)) continue;
          seen.add(skill.id);
          recent.push(skill.id);
        }
      }
      return recent;
    }
  },
  policies: policyService,
  publicBrands
});
const runtimeKnowledgeSets = new RuntimeKnowledgeSetService({
  knowledgeSets,
  policies: policyService,
  storage: knowledgeSetStorage,
  resourceAccessLogs,
  securityAlerts: alertEvaluation,
  publicBrands
});
const dingtalkOrgProvider = new DingTalkOrgProvider(dingtalkClient, {
  loadUserDetailCache: createDingTalkDetailCacheLoader(db as unknown as DingTalkDetailCacheDb)
});
const orgSyncService = new OrgSyncService({
  provider: dingtalkOrgProvider,
  departments,
  users,
  memberships: departmentMemberships,
  organizations,
  organizationMemberships,
  jobs: syncJobs,
  resourceAccessLogs,
  afterSuccessfulSync: () => securityDomains.refreshAll()
});
const holidayCalendarSync = new HolidayCalendarSync({ costProfiles, logger: console });
const orgSyncScheduler = new OrgSyncScheduler(orgSyncService, syncJobs, {
  enabled: appConfig.orgSync.enabled,
  intervalMinutes: appConfig.orgSync.intervalMinutes,
  dailyAt: appConfig.orgSync.dailyAt,
  timezone: appConfig.orgSync.timezone
});
const sessionCookies = createSessionCookieManager({
  cookieName: appConfig.sessionCookie.name,
  secret: appConfig.sessionCookie.secret,
  maxAgeMs: appConfig.sessionCookie.maxAgeMs,
  secure: appConfig.sessionCookie.secure,
  sameSite: "lax"
});
const securityDomainAccess = new SecurityDomainAccessControl(db, {
  cookieName: `${appConfig.sessionCookie.name}_security_domain_access`,
  secret: appConfig.sessionCookie.secret,
  secure: appConfig.sessionCookie.secure
});
const oauthStates = createOAuthStateCookieManager({
  cookieName: `${appConfig.sessionCookie.name}_oauth_state`,
  secret: appConfig.sessionCookie.secret,
  maxAgeMs: 10 * 60 * 1000,
  secure: appConfig.sessionCookie.secure,
  sameSite: "lax"
});
const reasoningEffortSchema = z.enum(REASONING_EFFORT_VALUES);
type LiveRuntimeThread = Awaited<ReturnType<CodexRuntime["startThreadWithOptions"]>>;
const liveRuntimeThreads = new Map<string, LiveRuntimeThread>();
const threadSessionEnsureInFlight = new Map<string, Promise<SessionRecord>>();
const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const crestMcpProxyScriptPath = path.resolve(moduleDir, "..", "scripts", "crest-mcp-proxy.mjs");
const dwsProxyScriptPath = path.resolve(moduleDir, "..", "scripts", "dws-proxy.mjs");
const RUNTIME_CAPABILITIES_RUN_CONFIG_KEY = "_agentStudioRuntimeCapabilities";
const RUNTIME_HINTS_RUN_CONFIG_KEY = "_agentStudioRuntimeHints";
const RUNTIME_PROXY_TOKEN_REFRESH_SKEW_MS = 15 * 60_000;

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function extractCodexThreadIdFromRuntimeEvent(event: { type?: string; raw?: unknown }): string | undefined {
  if (event.type !== "thread.started") return undefined;
  const raw = asRecord(event.raw);
  const threadId = typeof raw?.thread_id === "string" ? raw.thread_id.trim() : "";
  return threadId || undefined;
}

function appendRuntimeAnswerPreview(
  current: string,
  event: { delta?: string; text?: string; raw?: unknown },
  phaseByItemId?: Map<string, string>
): string {
  const raw = asRecord(event.raw);
  const item = asRecord(raw?.item);
  const itemType = typeof item?.type === "string" ? item.type : "";
  if (itemType !== "agent_message") return current;
  const itemId = typeof item?.id === "string" ? item.id.trim() : "";
  const phase = normalizeRuntimeAgentMessagePhase(item?.phase);
  if (itemId && phase) {
    phaseByItemId?.set(itemId, phase);
  }
  const resolvedPhase = phase || (itemId ? phaseByItemId?.get(itemId) || "" : "");
  if (resolvedPhase && resolvedPhase !== "final_answer") return current;
  if (raw?.type === "item.completed") return current;
  if (event.delta) return current + event.delta;
  if (event.text && !current) return event.text;
  return current;
}

function normalizeRuntimeAgentMessagePhase(value: unknown): string {
  return typeof value === "string" ? value.trim().replace(/[-\s]+/g, "_").toLowerCase() : "";
}

function runtimeErrorDetail(error: unknown): string {
  return error instanceof Error ? error.message : String(error || "");
}

function isRecoverableCodexResumeError(error: unknown): boolean {
  return /thread\/resume failed|no rollout found for thread id/i.test(runtimeErrorDetail(error));
}

function runtimeEventHasTurnSideEffect(event: { delta?: string; text?: string; raw?: unknown }): boolean {
  const raw = asRecord(event.raw);
  const item = asRecord(raw?.item);
  const itemType = typeof item?.type === "string" ? item.type : "";
  return Boolean(
    event.delta ||
    itemType === "agent_message" ||
    portalRuntimeEventHasAnySideEffect(event)
  );
}

async function readDeploymentDrainFiles(): Promise<string | undefined> {
  return readDeploymentDrainReason(deployDrainFilesForRole(appConfig.deployDrainFile, appConfig.serviceRole, chatSlot), (file, error) => {
    console.warn("failed to read deploy drain file", {
      path: file,
      detail: error instanceof Error ? error.message : String(error)
    });
  });
}

/** Whether the chat instance that recorded a run may still be working on it. */
async function isChatInstanceAlive(ownerInstanceId: string | undefined): Promise<boolean> {
  if (ownerInstanceId && ownerInstanceId === chatInstanceId) return true;
  if (!chatCluster.enabled) return false;
  const statuses = await chatCluster.statuses();
  // Unreadable peer: do not reclaim what it may still be processing.
  if (statuses.some((status) => status.state === "unknown")) return true;
  const up = statuses.filter((status) => status.state === "up");
  // Rows written by a release before ownership tracking: any running peer may own them.
  if (!ownerInstanceId) return up.length > 0;
  return up.some((status) => status.instanceId === ownerInstanceId);
}

/**
 * Reason to reject new work. A blue-green chat slot being drained while its
 * peer is ready hands work over instead of rejecting it, so users only see
 * the drain message when no instance can take the request.
 */
async function getDeploymentDrainReason(): Promise<string | undefined> {
  const reason = await readDeploymentDrainFiles();
  if (!reason || !chatRetirement) return reason;
  if (chatRetirement.isRetiring()) return undefined;
  await chatRetirement.poll();
  return chatRetirement.isRetiring() ? undefined : chatRetirement.userFacingDrainReason();
}

// A retiring chat slot releases the writers of threads it no longer runs: at
// once for idle app-server processes, within about a minute otherwise.
const PEER_THREAD_WRITER_WAIT_MS = 90_000;
const PEER_THREAD_WRITER_RETRY_MS = 2_000;

async function resumeCodexThreadAcrossChatSlots<T>(
  resume: () => Promise<T>,
  input: { sessionId: string; codexThreadId: string; wait: boolean }
): Promise<T> {
  const deadline = Date.now() + PEER_THREAD_WRITER_WAIT_MS;
  let waiting = false;
  while (true) {
    try {
      const resumed = await resume();
      if (waiting) console.info("codex thread writer released by the other chat slot", input);
      return resumed;
    } catch (error) {
      // Resuming without the writer would continue the conversation without its
      // Codex context, so wait for the handover instead.
      if (!input.wait || !chatCluster.enabled || !isCodexThreadWriterConflict(error) || Date.now() >= deadline) throw error;
      if (!waiting) console.info("codex thread writer is held by another chat slot; waiting for release", input);
      waiting = true;
      await new Promise<void>((resolve) => setTimeout(resolve, PEER_THREAD_WRITER_RETRY_MS));
    }
  }
}

async function restoreLiveRuntimeThreadUnlocked(
  session: SessionRecord,
  timing?: RuntimeStartupTimer,
  options: { waitForPeerWriter?: boolean } = {}
): Promise<LiveRuntimeThread | undefined> {
  const cached = liveRuntimeThreads.get(session.sessionId);
  if (cached) {
    timing?.mark("restore_runtime.cached", { sessionId: session.sessionId });
    return cached;
  }

  const codexThreadId = trimOrUndefined(session.codexThreadId);
  if (!codexThreadId) {
    timing?.mark("restore_runtime.missing_codex_thread_id", { sessionId: session.sessionId });
    return undefined;
  }

  try {
    const time = async <T>(
      name: string,
      action: () => Promise<T>,
      metadata?: Record<string, unknown>
    ): Promise<T> => (timing ? timing.time(name, action, metadata) : action());
    const sourceCodexRunConfig = withoutInternalRuntimeMetadata(session.codexRunConfig);
    const existingCodexHome = codexHomeFromRunConfig(session.codexRunConfig);
    const materializedCodexHome = existingCodexHome
      ? {
          codexHome: existingCodexHome,
          codexRunConfig: withRunConfigCodexHome(sourceCodexRunConfig, existingCodexHome)
        }
      : (
          await time("restore_runtime.materialize_shared_codex_home", () =>
            materializeSharedCodexHomeForSessionRecord({
              session,
              codexRunConfig: sourceCodexRunConfig
            })
          )
        ) ??
        await time("restore_runtime.materialize_codex_home", () =>
          materializeCodexHomeForRunConfig({
            scopeId: session.threadId ? `thread-${session.threadId}` : `session-${session.sessionId}`,
            codexRunConfig: sourceCodexRunConfig
          })
        );
    const capabilityReconciliation = await time(
      "restore_runtime.reconcile_capabilities",
      () => reconcileRuntimeHomeCapabilities({
        codexHome: materializedCodexHome.codexHome,
        codexRunConfig: materializedCodexHome.codexRunConfig,
        userId: session.userId
      })
    );
    if (capabilityReconciliation.changed) {
      console.info("runtime capabilities reconciled", {
        sessionId: session.sessionId,
        expectedSkillCount: capabilityReconciliation.expectedSkills.length,
        mountedSkillCount: capabilityReconciliation.mountedSkills.length,
        expectedPluginCount: capabilityReconciliation.expectedPlugins.length,
        mountedPluginCount: capabilityReconciliation.mountedPlugins.length
      });
    }
    if (existingCodexHome) {
      timing?.mark("restore_runtime.reuse_codex_home", { sessionId: session.sessionId });
    }
    const runtimeLaunch = await time("restore_runtime.resolve_launch_config", () =>
      resolveRuntimeLaunchConfig({
        userId: session.userId,
        workspace: session.workspace,
        codexRunConfig: materializedCodexHome.codexRunConfig
      })
    );
    const providerSnapshot = await time("restore_runtime.resolve_provider_snapshot", () =>
      resolveProviderSnapshot({
        existingSnapshot: session.providerSnapshot,
        fallbackToLocalAuth: true
      })
    );
    const sessionRuntime = createRuntimeForProviderSnapshot(providerSnapshot, {
      configOverrides: runtimeLaunch.configOverrides,
      envOverrides: {
        ...(runtimeLaunch.envOverrides ?? {}),
        ...actionConnectorRuntimeEnvFromRunConfig(materializedCodexHome.codexRunConfig),
        CODEX_HOME: materializedCodexHome.codexHome
      }
    });
    const liveThread = await time("restore_runtime.resume_thread", () =>
      resumeCodexThreadAcrossChatSlots(
        () =>
          sessionRuntime.resumeThreadWithOptions({
            threadId: codexThreadId,
            model: session.model,
            reasoningEffort: session.reasoningEffort,
            workspace: session.workspace,
            codexRunConfig: stripInternalRunConfigMetadata(runtimeLaunch.codexRunConfig),
            skillRefresh: {
              cwds: [session.workspace],
              fingerprint: capabilityReconciliation.fingerprint
            }
          }),
        { sessionId: session.sessionId, codexThreadId, wait: options.waitForPeerWriter !== false }
      )
    );
    if (stableJson(session.codexRunConfig) !== stableJson(runtimeLaunch.codexRunConfig)) {
      await time("restore_runtime.persist_updated_config", () =>
        sessions.update(session.sessionId, {
          codexRunConfig: runtimeLaunch.codexRunConfig
        })
      );
    }
    liveRuntimeThreads.set(session.sessionId, liveThread);
    return liveThread;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.warn("failed to resume codex thread", {
      sessionId: session.sessionId,
      codexThreadId,
      detail
    });
    return undefined;
  }
}

async function restoreLiveRuntimeThread(
  session: SessionRecord,
  timing?: RuntimeStartupTimer,
  options: { waitForPeerWriter?: boolean } = {}
): Promise<LiveRuntimeThread | undefined> {
  return await withCodexThreadRuntimeLease(session.threadId ?? session.sessionId, () =>
    restoreLiveRuntimeThreadUnlocked(session, timing, options)
  );
}

function runtimePrewarmLimit(): number {
  const configured = Number.parseInt((process.env.CODEX_APP_SERVER_PREWARM_LIMIT || "").trim(), 10);
  if (Number.isFinite(configured) && configured > 0) return configured;
  const parsed = Number.parseInt((process.env.CODEX_APP_SERVER_MAX_PROCESSES || "").trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 4) : 4;
}

function runtimePrewarmHours(): number {
  const parsed = Number.parseInt((process.env.CODEX_APP_SERVER_PREWARM_HOURS || "").trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 24;
}

async function prewarmAppServerRuntimeSessions(options: { skipThreadIds?: Set<string> } = {}): Promise<void> {
  if (!isAppServerRuntimeEnabled()) return;
  const limit = runtimePrewarmLimit();
  const cutoff = new Date(Date.now() - runtimePrewarmHours() * 60 * 60_000);
  const rows = await (db as never as {
    runtimeSession: {
      findMany(args: {
        where: { status: "active"; updatedAt: { gte: Date }; externalId?: { not: null } };
        select: { externalId: true };
        orderBy: { updatedAt: "desc" };
        take: number;
      }): Promise<Array<{ externalId: string | null }>>;
    };
  }).runtimeSession.findMany({
    where: {
      status: "active",
      updatedAt: { gte: cutoff },
      externalId: { not: null }
    },
    select: { externalId: true },
    orderBy: { updatedAt: "desc" },
    take: Math.max(limit * 8, limit)
  });

  const seenScopes = new Set<string>();
  const seenThreads = new Set<string>();
  let attempted = 0;
  let restored = 0;
  for (const row of rows) {
    if (attempted >= limit) break;
    const sessionId = trimOrUndefined(row.externalId);
    if (!sessionId) continue;
    const session = await sessions.peek(sessionId);
    const codexHome = codexHomeFromRunConfig(session?.codexRunConfig);
    const codexThreadId = trimOrUndefined(session?.codexThreadId);
    if (!session || !codexHome || !codexThreadId) continue;
    const leaseThreadId = session.threadId ?? session.sessionId;
    if (seenThreads.has(leaseThreadId)) continue;
    if (session.threadId && options.skipThreadIds?.has(session.threadId)) continue;
    seenThreads.add(leaseThreadId);
    const scopeKey = `${codexHome}::${stableJson(session.providerSnapshot?.runtimeOptions)}`;
    if (seenScopes.has(scopeKey)) continue;
    seenScopes.add(scopeKey);
    attempted += 1;
    // Prewarm is opportunistic; never wait for another slot to release a thread.
    const liveThread = await withCodexThreadRuntimeLease(leaseThreadId, () =>
      restoreLiveRuntimeThread(session, undefined, { waitForPeerWriter: false })
    );
    if (liveThread) restored += 1;
  }
  console.log("app-server runtime prewarm completed", {
    attempted,
    restored,
    limit,
    cutoff: cutoff.toISOString()
  });
}

async function materializeSharedCodexHomeForSessionRecord(input: {
  session: SessionRecord;
  codexRunConfig?: Record<string, unknown>;
}): Promise<{ codexHome: string; codexRunConfig?: Record<string, unknown> } | undefined> {
  return materializeSharedCodexHomeForRuntimeOwner({
    organizationId: input.session.organizationId,
    userId: input.session.userId,
    codexRunConfig: input.codexRunConfig
  });
}

async function materializeSharedCodexHomeForRuntimeOwner(input: {
  organizationId?: string | null;
  userId?: string | null;
  codexRunConfig?: Record<string, unknown>;
}): Promise<{ codexHome: string; codexRunConfig?: Record<string, unknown> } | undefined> {
  const organizationId = trimOrUndefined(input.organizationId);
  const userId = trimOrUndefined(input.userId);
  if (!organizationId || !userId) {
    return undefined;
  }
  const organization = await organizations.getById(organizationId).catch(() => undefined);
  const modeId = modeIdFromRunConfig(input.codexRunConfig) ?? "default";
  return await materializeSharedCodexHomeForRunConfig({
    currentUser: {
      id: userId,
      organizationId,
      organizationSlug: organization?.slug
    },
    modeId,
    codexRunConfig: input.codexRunConfig
  });
}

async function refreshLiveRuntimeThread(session: SessionRecord): Promise<SessionRecord | undefined> {
  liveRuntimeThreads.delete(session.sessionId);
  const restored = await restoreLiveRuntimeThread(session);
  if (!restored) return undefined;
  return await sessions.peek(session.sessionId) ?? session;
}

async function persistSessionCodexThreadId(session: SessionRecord, codexThreadId: string): Promise<SessionRecord> {
  const normalized = trimOrUndefined(codexThreadId);
  if (!normalized) {
    return session;
  }
  try {
    if (session.threadId) {
      const agentThread = await threads.get(session.threadId, session.organizationId);
      const existingBinding = trimOrUndefined(agentThread?.codexThreadId);
      assertCodexThreadContinuity({
        expectedCodexThreadId: existingBinding,
        observedCodexThreadId: normalized,
        scope: "Agent thread"
      });
      if (!existingBinding) {
        await threads.update(session.threadId, { codexThreadId: normalized });
      }
    }
    return trimOrUndefined(session.codexThreadId) === normalized
      ? session
      : await sessions.update(session.sessionId, { codexThreadId: normalized });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.warn("failed to persist codex thread id", {
      sessionId: session.sessionId,
      codexThreadId: normalized,
      detail
    });
    return session;
  }
}

async function retireLiveRuntimeSession(
  session: SessionRecord | undefined,
  input: { status?: "ended" | "failed"; reason: string; logLabel?: string }
): Promise<void> {
  if (!session?.sessionId) return;
  liveRuntimeThreads.delete(session.sessionId);
  try {
    await sessions.retire(session.sessionId, input.status ?? "ended");
  } catch (error) {
    console.warn(`${input.logLabel ?? "runtime"} failed to retire live runtime session`, {
      sessionId: session.sessionId,
      threadId: session.threadId,
      codexThreadId: session.codexThreadId,
      reason: input.reason,
      detail: error instanceof Error ? error.message : String(error)
    });
    return;
  }
  console.log(`${input.logLabel ?? "runtime"} retired live runtime session`, {
    sessionId: session.sessionId,
    threadId: session.threadId,
    codexThreadId: session.codexThreadId,
    status: input.status ?? "ended",
    reason: input.reason
  });
}

const createSessionSchema = z.object({
  session_id: z.string().optional(),
  model: z.string().optional(),
  reasoning_effort: reasoningEffortSchema.optional(),
  knowledge_set_ids: z.array(z.string()).optional(),
  codex_run_config: z.record(z.unknown()).optional()
});

const streamSchema = z.object({
  thread_id: z.string().min(1).optional(),
  /** Single-request send on a thread the browser has not created on the server yet. */
  new_thread: z
    .object({
      id: z.string().trim().regex(/^[a-f0-9]{32}$/),
      external_id: z.string().trim().min(1).max(200).optional(),
      title: z.string().max(500).optional(),
      folder_id: z.string().trim().min(1).nullable().optional(),
      local_root_id: z.string().min(1).nullable().optional(),
      /** The task's own settings (with its enabled skills); the top-level config is the session's. */
      codex_run_config: z.record(z.unknown()).optional()
    })
    .optional(),
  model: z.string().optional(),
  reasoning_effort: reasoningEffortSchema.optional(),
  knowledge_set_ids: z.array(z.string()).optional(),
  codex_run_config: z.record(z.unknown()).optional(),
  allow_mode_change: z.boolean().optional(),
  client_run_id: z.string().trim().min(1).max(128).regex(/^[a-zA-Z0-9._:-]+$/).optional(),
  client_assistant_message_id: z.string().trim().min(1).max(256).optional(),
  user_message_id: z.string().trim().min(1).optional(),
  client_user_message_id: z.string().trim().min(1).optional(),
  parent_id: z.string().trim().min(1).nullable().optional(),
  user_message: z.unknown().optional(),
  display_message: z.string().optional(),
  selected_skill_ids: z.array(z.string().trim().min(1)).max(20).optional(),
  portal_locale: z.enum(["en", "zh-CN"]).optional(),
  message: z.string().min(1)
});

const portalChatCancelSchema = z.object({
  /** Optional after a page reload: the running response is then located by thread. */
  session_id: z.string().trim().min(1).optional(),
  thread_id: z.string().trim().min(1).optional(),
  client_run_id: z.string().trim().min(1).max(128).regex(/^[a-zA-Z0-9._:-]+$/).optional(),
  user_message_id: z.string().trim().min(1).optional(),
  client_cancel_clicked_at: z.string().trim().min(1).optional(),
  client_cancel_source: z.string().trim().min(1).optional()
});

const portalChatSteerSchema = z.object({
  /** Optional after a page reload: the running response is then located by thread. */
  session_id: z.string().trim().min(1).optional(),
  thread_id: z.string().trim().min(1),
  client_run_id: z.string().trim().min(1).max(128).regex(/^[a-zA-Z0-9._:-]+$/).optional(),
  client_steer_id: z.string().trim().min(1).max(128).regex(/^[a-zA-Z0-9._:-]+$/),
  message: z.string().trim().min(1),
  /** Set when the steer answers a request_user_input_async question card. */
  user_input_request_id: z.string().trim().min(1).max(200).optional()
});

const DIRECT_CHAT_MESSAGE_MAX_CHARS = 20_000;
const DIRECT_CHAT_MESSAGE_TOO_LARGE_DETAIL =
  "This message is too large to send directly. Upload the content as a .txt or .log file, then send a short question. Direct messages are limited to 20,000 characters.";

class DirectChatMessageTooLargeError extends Error {
  readonly code = "DIRECT_CHAT_MESSAGE_TOO_LARGE";
  readonly reasonCode = "direct_chat_message_too_large";

  constructor(readonly characters: number) {
    super(DIRECT_CHAT_MESSAGE_TOO_LARGE_DETAIL);
    this.name = "DirectChatMessageTooLargeError";
  }
}

function isDirectChatMessageTooLargeError(error: unknown): error is DirectChatMessageTooLargeError {
  return error instanceof DirectChatMessageTooLargeError;
}

function assertDirectChatMessageWithinLimit(message: string): void {
  if (message.length <= DIRECT_CHAT_MESSAGE_MAX_CHARS) return;
  throw new DirectChatMessageTooLargeError(message.length);
}

const crestChatStreamSchema = z.object({
  clientId: z.string().trim().min(1),
  clientSecret: z.string().trim().min(1),
  delegationToken: z.string().trim().min(1),
  delegationRefreshToken: z.string().trim().min(1).optional(),
  delegationRefreshExpiresAt: z.string().trim().min(1).optional(),
  clientRunId: z.string().trim().min(1).max(80).optional(),
  conversationId: z.string().trim().min(1).max(160),
  message: z.string().trim().min(1).max(8000),
  context: z.record(z.unknown()).optional(),
  attachments: z
    .array(
      z.object({
        fileId: z.string().trim().min(1).max(80),
        name: z.string().trim().min(1).max(180),
        mimeType: z.string().trim().max(120).optional(),
        bytes: z.number().int().nonnegative().optional(),
        sha256: z.string().trim().max(80).optional()
      })
    )
    .max(10)
    .optional()
});

const crestChatCancelSchema = z.object({
  clientId: z.string().trim().min(1),
  clientSecret: z.string().trim().min(1),
  delegationToken: z.string().trim().min(1),
  delegationRefreshToken: z.string().trim().min(1).optional(),
  delegationRefreshExpiresAt: z.string().trim().min(1).optional(),
  clientRunId: z.string().trim().min(1).max(80)
});

const crestDelegationIntrospectionSchema = z.object({
  active: z.boolean(),
  user: z
    .object({
      id: z.string().trim().min(1),
      domainName: z.string().trim().optional(),
      email: z.string().trim().email().optional(),
      fullName: z.string().trim().optional(),
      businessUnitId: z.string().trim().optional(),
      businessUnitName: z.string().trim().optional(),
      roleNames: z.array(z.string()).optional(),
      appNames: z.array(z.string()).optional(),
      defaultCurrency: z.string().trim().optional()
    })
    .passthrough(),
  delegationExpiresAt: z.string().trim().min(1)
});

const crestDelegationRefreshSchema = z.object({
  user: crestDelegationIntrospectionSchema.shape.user,
  delegationToken: z.string().trim().min(1),
  delegationExpiresAt: z.string().trim().min(1),
  delegationRefreshToken: z.string().trim().min(1).optional(),
  delegationRefreshExpiresAt: z.string().trim().min(1).optional()
});

const crestArtifactContentSchema = z.object({
  clientId: z.string().trim().min(1),
  clientSecret: z.string().trim().min(1),
  delegationToken: z.string().trim().min(1),
  delegationRefreshToken: z.string().trim().min(1).optional(),
  delegationRefreshExpiresAt: z.string().trim().min(1).optional(),
  threadId: z.string().trim().min(1),
  artifactId: z.string().trim().min(1),
  disposition: z.enum(["inline", "attachment"]).optional()
});

const createThreadSchema = z.object({
  /** Client-chosen id (32 hex chars) so creation can be retried without duplicates. */
  id: z.string().trim().regex(/^[a-f0-9]{32}$/).optional(),
  local_root_id: z.string().min(1).nullable().optional(),
  title: z.string().optional(),
  external_id: z.string().optional(),
  model: z.string().optional(),
  reasoning_effort: reasoningEffortSchema.optional(),
  knowledge_set_ids: z.array(z.string()).optional(),
  codex_run_config: z.record(z.unknown()).optional(),
  folder_id: z.string().trim().min(1).nullable().optional(),
  start_session: z.boolean().optional()
});

const patchThreadSchema = z.object({
  title: z.string().optional(),
  status: z.enum(["regular", "archived"]).optional(),
  model: z.string().optional(),
  reasoning_effort: reasoningEffortSchema.optional(),
  codex_run_config: z.record(z.unknown()).optional(),
  folder_id: z.string().trim().min(1).nullable().optional()
});

const updateThreadSkillsSchema = z.object({
  mode_id: z.string().trim().min(1),
  skill_ids: z.array(z.string().trim().min(1)).max(20)
});

const appendMessageSchema = z.object({
  parent_id: z.string().nullable().optional(),
  message: z.unknown(),
  run_config: z.record(z.unknown()).optional(),
  created_at: z.string().optional(),
  updated_at: z.string().optional()
});

const replaceMessagesSchema = z.object({
  head_id: z.string().nullable().optional(),
  messages: z.array(appendMessageSchema)
});

const feedbackSchema = z.object({
  type: z.enum(["positive", "negative"]),
  message_id: z.string().trim().min(1),
  content_preview: z.string().optional(),
  comment: z.string().max(1000).optional()
});

const createThreadPublicShareSchema = z.object({
  selected_turn_ids: z.array(z.string().min(1)).min(1)
});

const browseDirectoriesSchema = z.object({
  path: z.string().optional()
});

const threadFileContentQuerySchema = z
  .object({
    relative_path: z.string().optional(),
    path: z.string().optional(),
    preview: z.enum(["pdf", "auto", "text", "table", "diagram"]).optional(),
    offset: z.string().optional(),
    limit: z.string().optional(),
    search: z.string().optional(),
    sheet: z.string().optional(),
    row_offset: z.string().optional(),
    row_limit: z.string().optional(),
    column_offset: z.string().optional(),
    column_limit: z.string().optional()
  })
  .refine((value) => Boolean(trimOrUndefined(value.relative_path) || trimOrUndefined(value.path)), {
    message: "Either relative_path or path is required"
  });

const attachmentContentQuerySchema = z.object({
  relative_path: z.string().trim().min(1)
});

const artifactResolveQuerySchema = z.object({
  path: z.string().trim().min(1)
});

const artifactContentQuerySchema = z.object({
  disposition: z.enum(["inline", "attachment"]).optional()
});

const artifactPathContentQuerySchema = artifactResolveQuerySchema.extend({
  disposition: z.enum(["inline", "attachment"]).optional(),
  preview: z.enum(["pdf", "auto", "text", "table", "diagram"]).optional(),
  offset: z.string().optional(),
  limit: z.string().optional(),
  search: z.string().optional(),
  sheet: z.string().optional(),
  row_offset: z.string().optional(),
  row_limit: z.string().optional(),
  column_offset: z.string().optional(),
  column_limit: z.string().optional()
});

const inlineVisualizationContentQuerySchema = z.object({
  file: z.string().trim().min(1).max(255)
});

type SessionOptions = {
  userId: string;
  organizationId: string;
  model: string;
  reasoningEffort: ReasoningEffort;
  workspace: string;
  codexRunConfig?: Record<string, unknown>;
  codexHome?: string;
  providerSnapshot: ManagedCodexProviderSnapshot;
};

type RuntimeCapabilityFingerprint = {
  localComputer?: { bindingId: string };
  crestCrm?: {
    enabled: true;
    proxyTokenExpiresAt: string;
  };
  dingtalkDws?: {
    enabled: true;
    proxyTokenExpiresAt: string;
  };
};

type DesiredRuntimeCapabilities = {
  crestCrm?: {
    enabled: true;
  };
  dingtalkDws?: {
    enabled: true;
  };
};

type RuntimeLaunchConfig = {
  configOverrides?: Record<string, unknown>;
  codexRunConfig?: Record<string, unknown>;
  envOverrides?: Record<string, string>;
};

type ModeSelection = {
  modeId: string;
  workspaceRootPath: string;
  runtimeProfile: PortalRuntimeOptionRunProfile;
};

type EnabledSkillSelection = {
  id: string;
  name: string;
  managedSkillId?: string;
  sourcePath?: string;
  activationPrompt?: string;
};

type CurrentActor = {
  id: string;
  userType?: string;
  role?: string;
  organizationId: string;
  organizationSlug?: string;
  organizationType?: string;
  membershipType?: string;
};

const QUOTA_ACCESS_DENIED_MESSAGE = "Current quota limit has been exceeded; cannot create a new session";

function statusCodeForSessionAccessError(error: unknown): number {
  if (isDeploymentDrainError(error)) return 503;
  if (isDirectChatMessageTooLargeError(error)) return 413;
  if (isChatAccessDeniedError(error)) return 403;
  const detail = error instanceof Error ? error.message : "";
  return detail === QUOTA_ACCESS_DENIED_MESSAGE ? 403 : 400;
}

function payloadForSessionAccessError(error: unknown, fallbackDetail: string, locale?: string | null): {
  detail: string;
  code?: string;
  reason_code?: string;
} {
  if (isDeploymentDrainError(error)) {
    return {
      detail: error.message,
      code: DEPLOYMENT_DRAIN_ERROR_CODE,
      reason_code: "deployment_drain"
    };
  }
  const runtimeError = presentCodexRuntimeError(error, locale);
  if (runtimeError) {
    return {
      detail: runtimeError.message,
      code: runtimeError.code,
      reason_code: runtimeError.code.toLowerCase()
    };
  }
  const detail = error instanceof Error ? error.message : fallbackDetail;
  if (isDirectChatMessageTooLargeError(error)) {
    return {
      detail,
      code: error.code,
      reason_code: error.reasonCode
    };
  }
  if (isChatAccessDeniedError(error)) {
    return {
      detail,
      code: error.code,
      reason_code: error.reasonCode ?? undefined
    };
  }
  if (detail === QUOTA_ACCESS_DENIED_MESSAGE) {
    return {
      detail,
      code: "QUOTA_LIMIT_REACHED"
    };
  }
  return { detail };
}

function stableJson(value: unknown): string {
  try {
    return JSON.stringify(value ?? null, (_key, currentValue) => {
      if (currentValue && typeof currentValue === "object" && !Array.isArray(currentValue)) {
        const record = currentValue as Record<string, unknown>;
        const sorted = Object.keys(record)
          .sort((left, right) => left.localeCompare(right))
          .reduce<Record<string, unknown>>((acc, key) => {
            acc[key] = record[key];
            return acc;
          }, {});
        return sorted;
      }
      return currentValue;
    });
  } catch {
    return String(value);
  }
}

function runtimeCapabilitiesFromRunConfig(
  codexRunConfig?: Record<string, unknown>
): RuntimeCapabilityFingerprint {
  const raw = asRecord(codexRunConfig?.[RUNTIME_CAPABILITIES_RUN_CONFIG_KEY]);
  const crestRaw = asRecord(raw?.crestCrm);
  const crestProxyTokenExpiresAt =
    typeof crestRaw?.proxyTokenExpiresAt === "string" ? trimOrUndefined(crestRaw.proxyTokenExpiresAt) : undefined;
  const dwsRaw = asRecord(raw?.dingtalkDws);
  const dwsProxyTokenExpiresAt =
    typeof dwsRaw?.proxyTokenExpiresAt === "string" ? trimOrUndefined(dwsRaw.proxyTokenExpiresAt) : undefined;
  const capabilities: RuntimeCapabilityFingerprint = {};
  if (crestRaw?.enabled === true && crestProxyTokenExpiresAt) {
    capabilities.crestCrm = {
      enabled: true,
      proxyTokenExpiresAt: crestProxyTokenExpiresAt
    };
  }
  if (dwsRaw?.enabled === true && dwsProxyTokenExpiresAt) {
    capabilities.dingtalkDws = {
      enabled: true,
      proxyTokenExpiresAt: dwsProxyTokenExpiresAt
    };
  }
  const localRaw = asRecord(raw?.localComputer);
  if (typeof localRaw?.bindingId === "string") capabilities.localComputer = { bindingId: localRaw.bindingId };
  return capabilities;
}

function withoutRuntimeCapabilityMetadata(
  codexRunConfig?: Record<string, unknown>
): Record<string, unknown> | undefined {
  if (!codexRunConfig) return codexRunConfig;
  const next = { ...codexRunConfig };
  delete next[RUNTIME_CAPABILITIES_RUN_CONFIG_KEY];
  return next;
}

function runtimeHintsFromRunConfig(codexRunConfig?: Record<string, unknown>): string[] {
  const raw = codexRunConfig?.[RUNTIME_HINTS_RUN_CONFIG_KEY];
  if (!Array.isArray(raw)) return [];
  const hints: string[] = [];
  for (const item of raw) {
    const hint = trimOrUndefined(typeof item === "string" ? item : undefined);
    if (hint && !hints.includes(hint)) hints.push(hint);
  }
  return hints;
}

function withoutRuntimeHintsMetadata(
  codexRunConfig?: Record<string, unknown>
): Record<string, unknown> | undefined {
  if (!codexRunConfig) return codexRunConfig;
  const next = { ...codexRunConfig };
  delete next[RUNTIME_HINTS_RUN_CONFIG_KEY];
  return next;
}

function withRuntimeHints(
  codexRunConfig: Record<string, unknown> | undefined,
  hints: string[]
): Record<string, unknown> | undefined {
  const next = withoutRuntimeHintsMetadata(codexRunConfig);
  const normalized = hints.map((hint) => trimOrUndefined(hint)).filter((hint): hint is string => Boolean(hint));
  if (normalized.length === 0) return next;
  return {
    ...(next ?? {}),
    [RUNTIME_HINTS_RUN_CONFIG_KEY]: Array.from(new Set(normalized))
  };
}

function withoutInternalRuntimeMetadata(
  codexRunConfig?: Record<string, unknown>
): Record<string, unknown> | undefined {
  return withoutRuntimeHintsMetadata(withoutRuntimeCapabilityMetadata(codexRunConfig));
}

function withRuntimeCapabilityMetadata(
  codexRunConfig: Record<string, unknown> | undefined,
  capabilities: RuntimeCapabilityFingerprint
): Record<string, unknown> | undefined {
  const next = withoutRuntimeCapabilityMetadata(codexRunConfig);
  if (!capabilities.crestCrm && !capabilities.dingtalkDws && !capabilities.localComputer) return next;
  return {
    ...(next ?? {}),
    [RUNTIME_CAPABILITIES_RUN_CONFIG_KEY]: capabilities
  };
}

function runtimeCapabilityComparableConfig(
  codexRunConfig?: Record<string, unknown>
): Record<string, unknown> | undefined {
  const next = withoutInternalRuntimeMetadata(codexRunConfig);
  if (!next) return next;
  const comparable = { ...next };
  delete comparable.enabledSkills;
  delete comparable[SKILL_ACTIVATION_PROMPTS_RUN_CONFIG_KEY];
  delete comparable.sandboxMode;
  delete comparable.approvalPolicy;
  delete comparable.networkAccessEnabled;
  delete comparable.webSearchMode;
  delete comparable.webSearchEnabled;
  delete comparable.additionalDirectories;
  return comparable;
}

function mergeRunConfigPreservingThreadSkills(
  persisted: Record<string, unknown> | undefined,
  incoming: Record<string, unknown> | undefined
): Record<string, unknown> | undefined {
  const persistedConfig = withoutInternalRuntimeMetadata(persisted);
  const incomingConfig = withoutInternalRuntimeMetadata(incoming);
  return mergeRunConfigPreservingSkillSelection(
    persistedConfig,
    incomingConfig,
    SKILL_ACTIVATION_PROMPTS_RUN_CONFIG_KEY
  );
}

function runtimeCapabilitiesAreCurrent(
  codexRunConfig: Record<string, unknown> | undefined,
  desired: DesiredRuntimeCapabilities,
  now = Date.now()
): boolean {
  const active = runtimeCapabilitiesFromRunConfig(codexRunConfig);
  if (desired.crestCrm?.enabled) {
    const expiresAt = active.crestCrm?.proxyTokenExpiresAt;
    if (!expiresAt) return false;
    const expiresAtMs = new Date(expiresAt).getTime();
    if (!(Number.isFinite(expiresAtMs) && expiresAtMs > now + RUNTIME_PROXY_TOKEN_REFRESH_SKEW_MS)) {
      return false;
    }
  } else if (active.crestCrm?.enabled === true) {
    return false;
  }
  if (desired.dingtalkDws?.enabled) {
    const expiresAt = active.dingtalkDws?.proxyTokenExpiresAt;
    if (!expiresAt) return false;
    const expiresAtMs = new Date(expiresAt).getTime();
    if (!(Number.isFinite(expiresAtMs) && expiresAtMs > now + RUNTIME_PROXY_TOKEN_REFRESH_SKEW_MS)) {
      return false;
    }
  } else if (active.dingtalkDws?.enabled === true) {
    return false;
  }
  return true;
}

function sessionOut(session: {
  sessionId: string;
  organizationId?: string;
  model: string;
  reasoningEffort: ReasoningEffort;
  workspace: string;
  createdAt: string;
  updatedAt: string;
}) {
  return {
    session_id: session.sessionId,
    organization_id: session.organizationId ?? null,
    model: session.model,
    reasoning_effort: session.reasoningEffort,
    workspace: session.workspace,
    created_at: session.createdAt,
    updated_at: session.updatedAt
  };
}

function latestAssistantMessageAt(thread: ThreadRecord): string | undefined {
  let latestTimestamp = 0;
  let latestIso: string | undefined;
  for (const item of thread.messages) {
    if (storedMessageRole(item.message) !== "assistant") continue;
    const message = asRecord(item.message);
    const candidate =
      item.updatedAt ??
      item.createdAt ??
      (typeof message?.updated_at === "string" ? message.updated_at : undefined) ??
      (typeof message?.created_at === "string" ? message.created_at : undefined);
    if (!candidate) continue;
    const timestamp = Date.parse(candidate);
    if (!Number.isFinite(timestamp) || timestamp <= latestTimestamp) continue;
    latestTimestamp = timestamp;
    latestIso = new Date(timestamp).toISOString();
  }
  return latestIso;
}

function hasUnreadAssistantCompletion(thread: ThreadRecord, lastReadAt?: string): boolean {
  if (!lastReadAt) return false;
  const latestAssistantAt = latestAssistantMessageAt(thread);
  if (!latestAssistantAt) return false;
  const readTimestamp = Date.parse(lastReadAt);
  const assistantTimestamp = Date.parse(latestAssistantAt);
  return Number.isFinite(readTimestamp) && Number.isFinite(assistantTimestamp) && assistantTimestamp > readTimestamp;
}

function threadOut(
  thread: ThreadRecord,
  options?: { isRunning?: boolean; hasUnreadCompletion?: boolean; brand?: PublicBrandRecord }
) {
  return {
    id: thread.id,
    organization_id: thread.organizationId ?? null,
    status: thread.status,
    title: options?.brand && thread.title ? applyBrandTextPolicy(thread.title, options.brand) : thread.title,
    external_id: thread.externalId,
    model: thread.model,
    reasoning_effort: thread.reasoningEffort,
    mode_id: modeIdFromRunConfig(thread.codexRunConfig) ?? null,
    workspace_id: thread.userWorkspaceId ?? null,
    folder_id: thread.workspaceFolderId ?? null,
    enabled_skills: enabledSkillSelectionsFromRunConfig(thread.codexRunConfig).map((skill) => ({
      id: skill.id,
      name: skill.name,
      managed_skill_id: skill.managedSkillId ?? null
    })),
    enabled_skill_names: enabledSkillNamesFromRunConfig(thread.codexRunConfig),
    created_at: thread.createdAt,
    updated_at: thread.updatedAt,
    ...(options?.isRunning !== undefined ? { is_running: options.isRunning } : {}),
    ...(options?.hasUnreadCompletion !== undefined
      ? { has_unread_completion: options.hasUnreadCompletion }
      : {})
  };
}

function feedbackOut(feedback: ThreadFeedback) {
  return {
    id: feedback.id,
    type: feedback.type,
    message_id: feedback.messageId ?? null,
    content_preview: feedback.contentPreview ?? null,
    comment: feedback.comment ?? null,
    user_id: feedback.userId ?? null,
    created_at: feedback.createdAt,
    updated_at: feedback.updatedAt ?? null
  };
}

function portalSteerEventOut(event: PortalSteerEventRecord) {
  return {
    id: event.id,
    thread_id: event.threadId,
    session_id: event.sessionId,
    source_user_message_id: event.sourceUserMessageId ?? null,
    turn_id: event.turnId ?? null,
    message: event.message,
    user_input_request_id: event.userInputRequestId ?? null,
    status: event.status,
    error_code: event.errorCode ?? null,
    resolved_at: event.resolvedAt ?? null,
    created_at: event.createdAt,
    updated_at: event.updatedAt
  };
}

function threadPublicShareOut(share: {
  id: string;
  token: string;
  title: string;
  selectedTurnCount: number;
  snapshot: unknown;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
  userDisplayName?: string;
}) {
  return {
    id: share.id,
    token: share.token,
    title: share.title,
    selected_turn_count: share.selectedTurnCount,
    public_path: `/share/${encodeURIComponent(share.token)}`,
    snapshot: rewritePublicShareKnowledgeImages(share.snapshot, share.token),
    user_display_name: share.userDisplayName,
    expires_at: share.expiresAt,
    created_at: share.createdAt,
    updated_at: share.updatedAt
  };
}

function trimOrUndefined(value: string | null | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

async function resolveActiveCrestIntegrationConfig() {
  const instance = await db.integrationInstance.findFirst({
    where: { type: "crest_crm", status: "active" },
    orderBy: { updatedAt: "desc" }
  });
  if (!instance) return appConfig.crest;

  const [configRow, secretRow] = await Promise.all([
    db.integrationInstanceConfig.findUnique({ where: { integrationInstanceId: instance.id } }),
    db.integrationInstanceSecret.findUnique({ where: { integrationInstanceId: instance.id } })
  ]);
  const config = asRecord(configRow?.config);
  const secret = asRecord(secretRow?.secretState);
  return {
    baseUrl: trimOrUndefined(config?.baseUrl as string | undefined) ?? appConfig.crest.baseUrl,
    clientId: trimOrUndefined(config?.clientId as string | undefined) ?? appConfig.crest.clientId,
    clientSecret:
      trimOrUndefined(secret?.clientSecret as string | undefined) ?? appConfig.crest.clientSecret
  };
}

function safeEqual(left: string | undefined, right: string | undefined): boolean {
  const a = Buffer.from(left ?? "");
  const b = Buffer.from(right ?? "");
  return a.length === b.length && timingSafeEqual(a, b);
}

async function assertCrestClient(input: { clientId?: string; clientSecret?: string }) {
  const config = await resolveActiveCrestIntegrationConfig();
  if (!config.clientId || !config.clientSecret || !config.baseUrl) {
    throw new Error("Crest CRM integration is not configured");
  }
  if (!safeEqual(input.clientId, config.clientId) || !safeEqual(input.clientSecret, config.clientSecret)) {
    throw new Error("Invalid Crest integration credentials");
  }
  return config;
}

async function introspectCrestDelegation(input: {
  baseUrl: string;
  clientId: string;
  clientSecret: string;
  delegationToken: string;
}) {
  const response = await fetch(`${input.baseUrl.replace(/\/+$/, "")}/v1/agent-studio/delegation/introspect`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      clientId: input.clientId,
      clientSecret: input.clientSecret,
      delegationToken: input.delegationToken
    })
  });
  const data = (await response.json().catch(() => ({}))) as unknown;
  if (!response.ok) {
    const detail = asRecord(data)?.detail;
    throw new Error(typeof detail === "string" ? detail : "Crest delegation introspection failed");
  }
  const parsed = crestDelegationIntrospectionSchema.parse(data);
  if (!parsed.active) throw new Error("Crest delegation is inactive");
  return parsed;
}

async function resolveCrestActor(input: {
  clientId: string;
  clientSecret: string;
  delegationToken: string;
  delegationRefreshToken?: string;
  delegationRefreshExpiresAt?: string;
}): Promise<CurrentActor> {
  const config = await assertCrestClient(input);
  const introspected = await introspectCrestDelegation({
    baseUrl: config.baseUrl,
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    delegationToken: input.delegationToken
  });
  const resolved = await resolveCrestUser({
    users,
    identities: authIdentities,
    memberships: organizationMemberships,
    organizations,
    identity: {
      user: introspected.user,
      delegationToken: input.delegationToken,
      delegationExpiresAt: introspected.delegationExpiresAt,
      delegationRefreshToken: input.delegationRefreshToken,
      delegationRefreshExpiresAt: input.delegationRefreshExpiresAt
    }
  });
  if (input.delegationRefreshToken) {
    await crestDelegationCredentials.upsertForUser({
      userId: resolved.user.id,
      providerSubject: `crest:${introspected.user.id}`,
      delegationToken: input.delegationToken,
      delegationExpiresAt: introspected.delegationExpiresAt,
      delegationRefreshToken: input.delegationRefreshToken,
      delegationRefreshExpiresAt: input.delegationRefreshExpiresAt
    });
  }
  return {
    id: resolved.user.id,
    userType: resolved.user.userType,
    role: resolved.user.role,
    organizationId: resolved.organizationId,
    organizationType: "internal",
    membershipType: INTERNAL_ORGANIZATION_MEMBERSHIP_TYPE
  };
}

async function canUseCrestMcpForUser(userId: string): Promise<boolean> {
  if (!(await hasUsableCrestDelegation(userId))) return false;
  const proxyScriptExists = await fs.access(crestMcpProxyScriptPath).then(
    () => true,
    () => false
  );
  return proxyScriptExists;
}

async function resolveDwsUserIdentity(userId: string): Promise<DwsUserIdentity | undefined> {
  if (!appConfig.dws.enabled) return undefined;
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      userType: true,
      status: true,
      manualDisabled: true,
      dingtalkCorpId: true,
      dingtalkUserId: true
    }
  });
  const dingtalkIdentity = (await authIdentities.listForUser(userId)).find((identity) => identity.provider === "dingtalk");
  const dingtalkProfile = asRecord(dingtalkIdentity?.profileJson);
  const dingtalkCorpId =
    trimOrUndefined(user?.dingtalkCorpId) ??
    trimOrUndefined(typeof dingtalkProfile?.corpId === "string" ? dingtalkProfile.corpId : undefined);
  const dingtalkUserId =
    trimOrUndefined(user?.dingtalkUserId) ??
    trimOrUndefined(typeof dingtalkProfile?.userId === "string" ? dingtalkProfile.userId : undefined) ??
    trimOrUndefined(
      typeof dingtalkProfile?.dingtalk_user_id === "string" ? dingtalkProfile.dingtalk_user_id : undefined
    );
  if (
    !user ||
    user.status !== "active" ||
    user.manualDisabled ||
    user.userType === "external_user" ||
    !dingtalkUserId
  ) {
    return undefined;
  }
  return {
    agentStudioUserId: user.id,
    ...(dingtalkCorpId ? { dingtalkCorpId } : {}),
    dingtalkUserId
  };
}

async function canUseDwsForUser(userId: string): Promise<boolean> {
  const [identity, executorReady, proxyScriptExists] = await Promise.all([
    resolveDwsUserIdentity(userId),
    dwsExecutor.isReady(),
    fs.access(dwsProxyScriptPath).then(() => true, () => false)
  ]);
  return Boolean(identity && executorReady && proxyScriptExists);
}

async function resolveAutomaticDwsSkillsForUser(
  userId: string
): Promise<Array<{ name: string; sourcePath: string }>> {
  if (!(await canUseDwsForUser(userId))) return [];
  return (await nativeCodexSkills.list())
    .filter((skill) => DWS_OFFICIAL_SKILL_NAMES.has(skill.name))
    .map((skill) => ({ name: skill.name, sourcePath: skill.sourcePath }));
}

async function resolveAutomaticRuntimeSkillsForUser(
  userId: string
): Promise<Array<{ name: string; sourcePath: string }>> {
  const providers = [resolveAutomaticDwsSkillsForUser] as const;
  const resolved = await Promise.all(providers.map((provider) => provider(userId)));
  const byName = new Map<string, { name: string; sourcePath: string }>();
  for (const skills of resolved) {
    for (const skill of skills) byName.set(skill.name, skill);
  }
  return [...byName.values()].sort((left, right) => left.name.localeCompare(right.name));
}

async function desiredRuntimeCapabilitiesForUser(userId?: string): Promise<DesiredRuntimeCapabilities> {
  if (!userId) return {};
  const [crestCrm, dingtalkDws] = await Promise.all([
    canUseCrestMcpForUser(userId),
    canUseDwsForUser(userId)
  ]);
  return {
    ...(crestCrm ? { crestCrm: { enabled: true as const } } : {}),
    ...(dingtalkDws ? { dingtalkDws: { enabled: true as const } } : {})
  };
}

async function buildCrestMcpRuntimeConfigForUser(
  userId: string,
  workspacePath?: string
): Promise<{ configOverrides: Record<string, unknown>; capabilities: RuntimeCapabilityFingerprint } | undefined> {
  if (!(await canUseCrestMcpForUser(userId))) return undefined;
  const proxyScriptPath =
    (workspacePath ? await materializeCrestMcpProxyScript(workspacePath) : undefined) ?? crestMcpProxyScriptPath;
  const proxyToken = issueCrestProxyTokenLease(userId);
  return {
    configOverrides: {
      mcp_servers: {
        crest_crm: {
          command: process.execPath,
          args: [proxyScriptPath],
          default_tools_approval_mode: "approve",
          env: {
            AGENT_STUDIO_BASE_URL: agentStudioInternalBaseUrl(),
            AGENT_STUDIO_CREST_PROXY_TOKEN: proxyToken.token
          }
        }
      }
    },
    capabilities: {
      crestCrm: {
        enabled: true,
        proxyTokenExpiresAt: proxyToken.expiresAt
      }
    }
  };
}

async function buildDwsRuntimeConfigForUser(
  userId: string,
  workspacePath?: string
): Promise<{
  proxyBinDir: string;
  envOverrides: Record<string, string>;
  capabilities: RuntimeCapabilityFingerprint;
} | undefined> {
  const workspace = trimOrUndefined(workspacePath);
  if (!workspace || !(await canUseDwsForUser(userId))) return undefined;
  const proxyPath = await materializeDwsProxyScript(workspace);
  if (!proxyPath) return undefined;
  const proxyToken = issueDwsProxyTokenLease({ userId, workspacePath: workspace });
  return {
    proxyBinDir: path.dirname(proxyPath),
    envOverrides: {
      AGENT_STUDIO_BASE_URL: agentStudioInternalBaseUrl(),
      AGENT_STUDIO_DWS_PROXY_TOKEN: proxyToken.token
    },
    capabilities: {
      dingtalkDws: {
        enabled: true,
        proxyTokenExpiresAt: proxyToken.expiresAt
      }
    }
  };
}

async function resolveRuntimeLaunchConfig(input: {
  userId?: string;
  /** Action Connector conversations have no Portal user; their local tools come from the connector's service device. */
  connectorId?: string;
  workspace?: string;
  codexRunConfig?: Record<string, unknown>;
}): Promise<RuntimeLaunchConfig> {
  const [crestMcp, dwsRuntime, publishedSystemSettings, localRuntime] = await Promise.all([
    input.userId ? buildCrestMcpRuntimeConfigForUser(input.userId, input.workspace) : undefined,
    input.userId ? buildDwsRuntimeConfigForUser(input.userId, input.workspace) : undefined,
    codexProviders.getPublishedSystemSettings(),
    buildLocalRuntime(db, agentStudioInternalBaseUrl(), input.userId, input.workspace, input.connectorId)
  ]);
  const pythonRuntimeSettings =
    publishedSystemSettings?.payload.pythonRuntime ?? createDefaultSystemSettingsPayload().pythonRuntime;
  if (pythonRuntimeSettings.enabled && pythonRuntimeSettings.sessionTmpEnabled && input.workspace) {
    await ensureRuntimeWorkspaceTmp(input.workspace);
  }
  if (input.workspace) {
    await prepareThreadWorkspaceForTurn(input.workspace);
    await ensureToolRuntimeEnvDirs(input.workspace, appConfig.sharedCodexRuntime.runtimeRoot);
    await fs.mkdir(inlineVisualizationDirectory(input.workspace), { recursive: true });
  }
  const toolEnv = buildToolRuntimeEnv({
    workspace: input.workspace
  });
  const sharedEnv = buildSharedRuntimeEnv({
    settings: pythonRuntimeSettings,
    workspace: input.workspace,
    baseEnv: { ...process.env, ...toolEnv }
  });
  const runtimeHint = sharedRuntimeHint(pythonRuntimeSettings);
  const runtimeHints = [
    ...(localRuntime ? [localRuntime.hint] : []),
    ...(runtimeHint ? [runtimeHint] : []),
    ...(input.workspace && appConfig.sharedCodexRuntime.runtimeRoot ? [TOOL_RUNTIME_FRESHNESS_HINT] : []),
    ...(workloadIsolationRequired() ? [WORKLOAD_MEMORY_HINT] : []),
    ...(input.workspace && pythonRuntimeSettings.enabled && pythonRuntimeSettings.sessionTmpEnabled
      ? [SCRATCH_SPACE_HINT]
      : []),
    // Fallback only: the managed visualize skill already names this directory.
    ...(input.workspace && !(await installedVisualizeSkillUsesDurableDirectory(appConfig.codex.baseHome))
      ? [inlineVisualizationRuntimeHint(input.workspace)]
      : [])
  ];
  const codexRunConfig = withRuntimeHints(
    withRuntimeCapabilityMetadata(
      input.codexRunConfig,
      {
        ...(localRuntime ? { localComputer: { bindingId: localRuntime.bindingId } } : {}),
        ...(crestMcp?.capabilities ?? {}),
        ...(dwsRuntime?.capabilities ?? {})
      }
    ),
    runtimeHints
  );
  const envOverrides = {
    ...toolEnv,
    ...sharedEnv,
    ...(workloadIsolationRequired() ? { NODE_OPTIONS: workloadNodeOptions(process.env.NODE_OPTIONS) } : {}),
    ...(dwsRuntime?.envOverrides ?? {}),
    ...(dwsRuntime
      ? {
          PATH: [dwsRuntime.proxyBinDir, sharedEnv.PATH || toolEnv.PATH || process.env.PATH].filter(Boolean).join(path.delimiter)
        }
      : {})
  };
  return {
    configOverrides: localRuntime ? { ...(crestMcp?.configOverrides ?? {}), mcp_servers: { ...((crestMcp?.configOverrides?.mcp_servers as Record<string, unknown>) ?? {}), local_computer: localRuntime.server } } : crestMcp?.configOverrides,
    envOverrides: Object.keys(envOverrides).length > 0 ? envOverrides : undefined,
    codexRunConfig
  };
}

const SHARED_RUNTIME_POLICY_SYNC_MS = 10 * 60 * 1000;

// The root cleanup timer reads the published temp retention from a state file, so the
// admin service keeps that file in step with system settings.
function startSharedRuntimeCleanupPolicySync(): void {
  const sync = async () => {
    try {
      const settings =
        (await codexProviders.getPublishedSystemSettings())?.payload.pythonRuntime ??
        createDefaultSystemSettingsPayload().pythonRuntime;
      await syncSharedRuntimeCleanupPolicy(settings);
    } catch (error) {
      console.warn("shared runtime cleanup policy sync failed", error instanceof Error ? error.message : String(error));
    }
  };
  void sync();
  setInterval(() => void sync(), SHARED_RUNTIME_POLICY_SYNC_MS).unref();
}

async function sessionRuntimeCapabilitiesAreCurrent(session: SessionRecord, userId?: string): Promise<boolean> {
  const local = await localBindingForWorkspace(db, userId ?? session.userId, session.workspace);
  if ((runtimeCapabilitiesFromRunConfig(session.codexRunConfig).localComputer?.bindingId ?? null) !== (local?.id ?? null)) return false;
  const desired = await desiredRuntimeCapabilitiesForUser(userId ?? session.userId);
  return runtimeCapabilitiesAreCurrent(session.codexRunConfig, desired);
}

async function materializeCrestMcpProxyScript(workspacePath: string): Promise<string | undefined> {
  const workspace = trimOrUndefined(workspacePath);
  if (!workspace) return undefined;
  const targetDir = path.join(workspace, ".agent-studio");
  const targetPath = path.join(targetDir, "crest-mcp-proxy.mjs");
  try {
    await fs.mkdir(targetDir, { recursive: true });
    await fs.copyFile(crestMcpProxyScriptPath, targetPath);
    await fs.chmod(targetPath, 0o644);
    return targetPath;
  } catch (error) {
    console.warn("failed to materialize Crest MCP proxy script", {
      workspacePath: workspace,
      detail: error instanceof Error ? error.message : String(error)
    });
    return undefined;
  }
}

async function materializeDwsProxyScript(workspacePath: string): Promise<string | undefined> {
  const workspace = trimOrUndefined(workspacePath);
  if (!workspace) return undefined;
  const targetDir = path.join(workspace, ".agent-studio", "dws-bin");
  const targetPath = path.join(targetDir, "dws");
  try {
    await fs.mkdir(targetDir, { recursive: true });
    await fs.copyFile(dwsProxyScriptPath, targetPath);
    await fs.chmod(targetPath, 0o755);
    return targetPath;
  } catch (error) {
    console.warn("failed to materialize DWS proxy script", {
      workspacePath: workspace,
      detail: error instanceof Error ? error.message : String(error)
    });
    return undefined;
  }
}

async function hasUsableCrestDelegation(userId: string): Promise<boolean> {
  const credential = await crestDelegationCredentials.getForUser(userId);
  if (crestDelegationCredentials.isUsable(credential)) return true;
  const identity = (await authIdentities.listForUser(userId)).find((item) => item.provider === "crest");
  const profile = asRecord(identity?.profileJson);
  const token = typeof profile?.delegationToken === "string" ? trimOrUndefined(profile.delegationToken) : undefined;
  const expiresAt =
    typeof profile?.delegationExpiresAt === "string" ? trimOrUndefined(profile.delegationExpiresAt) : undefined;
  if (!identity || !token) return false;
  return !expiresAt || new Date(expiresAt).getTime() > Date.now();
}

function agentStudioInternalBaseUrl(): string {
  return (process.env.AGENT_STUDIO_INTERNAL_BASE_URL || "").trim() || `http://127.0.0.1:${appConfig.port}`;
}

function createRuntimeForProviderSnapshot(
  snapshot?: ManagedCodexProviderSnapshot,
  overrides?: { envOverrides?: Record<string, string>; configOverrides?: Record<string, unknown> }
): CodexRuntime {
  const runtimeOptions = snapshot?.runtimeOptions;
  const hasEnvOverrides = Boolean(overrides?.envOverrides && Object.keys(overrides.envOverrides).length > 0);
  const hasConfigOverrides = Boolean(
    overrides?.configOverrides && Object.keys(overrides.configOverrides).length > 0
  );
  if (!hasEnvOverrides && !hasConfigOverrides) {
    return new CodexRuntime(runtimeOptions);
  }
  return new CodexRuntime({
    ...(runtimeOptions ?? {}),
    config: mergeCodexConfig(runtimeOptions?.config, overrides?.configOverrides),
    envOverrides: {
      ...(runtimeOptions?.envOverrides ?? {}),
      ...(overrides?.envOverrides ?? {})
    }
  });
}

/** Settings an admin may change after a thread started (the DeepSeek compaction threshold) follow the provider's current config. */
async function withCurrentProviderTuning(snapshot: ManagedCodexProviderSnapshot): Promise<ManagedCodexProviderSnapshot> {
  if (snapshot.kind !== "openai_api" || !snapshot.integrationInstanceId) return snapshot;
  const configRow = await db.integrationInstanceConfig.findUnique({ where: { integrationInstanceId: snapshot.integrationInstanceId } });
  if (!configRow) return snapshot;
  return withAutoCompactThreshold(snapshot, normalizeAutoCompactThreshold(asRecord(configRow.config)?.autoCompactThreshold));
}

async function resolveProviderSnapshot(input?: {
  existingSnapshot?: ManagedCodexProviderSnapshot;
  fallbackToLocalAuth?: boolean;
}): Promise<ManagedCodexProviderSnapshot> {
  const memorySettings =
    (await codexProviders.getPublishedSystemSettings())?.payload.codexMemory ??
    createDefaultSystemSettingsPayload().codexMemory;
  if (input?.existingSnapshot) {
    return applyCodexMemoryToProviderSnapshot(await withCurrentProviderTuning(input.existingSnapshot), memorySettings);
  }
  if (input?.fallbackToLocalAuth) {
    return applyCodexMemoryToProviderSnapshot(createLocalAuthProviderSnapshot(), memorySettings);
  }
  return await codexProviders.resolveActiveProviderSnapshot();
}

async function labelProviderModels(
  models: CodexModelCapability[],
  snapshot: ManagedCodexProviderSnapshot
): Promise<CodexModelCapability[]> {
  if (snapshot.kind === "chatgpt" || !snapshot.integrationInstanceId) return models;
  const [configRow, providerNames] = await Promise.all([
    db.integrationInstanceConfig.findUnique({ where: { integrationInstanceId: snapshot.integrationInstanceId } }),
    snapshot.kind === "openai_api"
      ? fetchProviderModelNames({ baseUrl: snapshot.config.baseUrl, apiKey: snapshot.secrets.apiKey })
      : Promise.resolve(new Map<string, string>())
  ]);
  return applyModelDisplayNames(models, {
    overrides: readModelDisplayNames(asRecord(configRow?.config) ?? undefined),
    providerNames
  });
}

const codexModelCatalog = new CodexModelCatalogService({
  listModels: async () => {
    const snapshot = await resolveProviderSnapshot();
    return await labelProviderModels(await createRuntimeForProviderSnapshot(snapshot).listModels(), snapshot);
  },
  fallbackCatalog: fallbackModelCatalog
});

function createThreadPublicShareToken(): string {
  return randomBytes(18).toString("base64url");
}

const THREAD_PUBLIC_SHARE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const KNOWLEDGE_SET_PATH_SEGMENT = `${path.sep}data${path.sep}knowledge-sets${path.sep}`;
const PUBLIC_SHARE_IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".svg", ".avif"]);
const KNOWLEDGE_SET_IMAGE_PATH_PATTERN =
  /\/usr\/local\/agent-studio\/data\/knowledge-sets\/Docs\/[^\n<>"'`]*?\.(?:png|jpe?g|gif|webp|bmp|svg|avif)/giu;

function publicShareKnowledgeImageUrl(token: string, imagePath: string): string {
  const query = new URLSearchParams({ path: imagePath });
  return `/public-api/thread-shares/${encodeURIComponent(token)}/files/content?${query.toString()}`;
}

function rewriteKnowledgeImagePathsInText(text: string, token: string): string {
  return text.replace(KNOWLEDGE_SET_IMAGE_PATH_PATTERN, (match) => publicShareKnowledgeImageUrl(token, match));
}

function rewritePublicShareKnowledgeImages(snapshot: unknown, token: string): unknown {
  const publicSnapshot = structuredClone(snapshot) as ThreadPublicShareSnapshot;
  for (const turn of publicSnapshot.turns ?? []) {
    for (const message of turn.messages ?? []) {
      for (const part of message.parts ?? []) {
        if (part.type === "text") {
          part.text = rewriteKnowledgeImagePathsInText(part.text, token);
        }
      }
      for (const row of message.processRows ?? []) {
        if (row.detail) {
          row.detail = rewriteKnowledgeImagePathsInText(row.detail, token);
        }
      }
    }
  }
  return publicSnapshot;
}

function collectKnowledgeImagePathsFromSnapshot(snapshot: ThreadPublicShareSnapshot): Set<string> {
  const imagePaths = new Set<string>();
  const addFromText = (text: string | undefined) => {
    if (!text) return;
    KNOWLEDGE_SET_IMAGE_PATH_PATTERN.lastIndex = 0;
    let match: RegExpExecArray | null = null;
    while ((match = KNOWLEDGE_SET_IMAGE_PATH_PATTERN.exec(text)) !== null) {
      imagePaths.add(path.resolve(match[0]));
    }
  };

  for (const turn of snapshot.turns ?? []) {
    for (const message of turn.messages ?? []) {
      for (const part of message.parts ?? []) {
        if (part.type === "text") {
          addFromText(part.text);
        }
      }
      for (const row of message.processRows ?? []) {
        addFromText(row.detail);
      }
    }
  }
  return imagePaths;
}

function isPublicShareKnowledgeImagePath(candidatePath: string): boolean {
  const normalized = path.resolve(candidatePath);
  const ext = path.extname(normalized).toLowerCase();
  return (
    normalized.includes(KNOWLEDGE_SET_PATH_SEGMENT) &&
    normalized.includes(`${path.sep}media${path.sep}`) &&
    PUBLIC_SHARE_IMAGE_EXTENSIONS.has(ext)
  );
}

async function resolveThreadPublicShareUserDisplayName(userId?: string): Promise<string | undefined> {
  const normalizedUserId = trimOrUndefined(userId);
  if (!normalizedUserId) return undefined;
  const user = await users.getById(normalizedUserId);
  return trimOrUndefined(user?.displayName) ?? trimOrUndefined(user?.email);
}

async function resolveThreadPublicShareSnapshotForRead<
  T extends {
    threadId: string;
    title: string;
    selectedTurnCount: number;
    snapshot: ThreadPublicShareSnapshot;
  }
>(share: T): Promise<T> {
  const leadMessageIds = share.snapshot.turns
    .map((turn) => trimOrUndefined(turn.leadMessageId))
    .filter((value): value is string => Boolean(value));
  if (leadMessageIds.length === 0) {
    return share;
  }

  const thread = await threads.get(share.threadId);
  if (!thread) {
    return share;
  }

  try {
    const rebuilt = buildThreadPublicShareSnapshotFromLeadMessageIds({
      thread,
      repository: { messages: thread.messages },
      selectedLeadMessageIds: leadMessageIds
    });
    return {
      ...share,
      title: rebuilt.title,
      selectedTurnCount: rebuilt.selectedTurnCount,
      snapshot: rebuilt.snapshot
    } as T;
  } catch {
    return share;
  }
}

function modeIdFromRunConfig(codexRunConfig?: Record<string, unknown>): string | undefined {
  const raw = codexRunConfig?.mode;
  return typeof raw === "string" ? trimOrUndefined(raw) : undefined;
}

function enabledSkillNamesFromRunConfig(codexRunConfig?: Record<string, unknown>): string[] {
  const names: string[] = [];
  for (const item of enabledSkillSelectionsFromRunConfig(codexRunConfig)) {
    if (!names.includes(item.name)) {
      names.push(item.name);
    }
  }
  return names;
}

function enabledSkillSelectionsFromRunConfig(codexRunConfig?: Record<string, unknown>): EnabledSkillSelection[] {
  const raw = codexRunConfig?.enabledSkills;
  if (!Array.isArray(raw)) return [];
  const selections: EnabledSkillSelection[] = [];
  const ids = new Set<string>();
  for (const item of raw) {
    if (typeof item === "string") {
      const skillName = trimOrUndefined(item);
      if (skillName && !ids.has(skillName)) {
        ids.add(skillName);
        selections.push({
          id: skillName,
          name: skillName
        });
      }
      continue;
    }
    const payload = asRecord(item);
    const managedSkillId =
      payload && typeof payload.managedSkillId === "string" ? trimOrUndefined(payload.managedSkillId) : undefined;
    const skillName =
      (payload && typeof payload.name === "string" ? trimOrUndefined(payload.name) : undefined) ||
      (payload && typeof payload.skillName === "string" ? trimOrUndefined(payload.skillName) : undefined);
    const selectionId =
      (payload && typeof payload.id === "string" ? trimOrUndefined(payload.id) : undefined) ||
      (managedSkillId ? `managed:${managedSkillId}` : skillName);
    const sourcePath = payload && typeof payload.sourcePath === "string" ? trimOrUndefined(payload.sourcePath) : undefined;
    if (!selectionId || !skillName || ids.has(selectionId)) continue;
    ids.add(selectionId);
    selections.push({
      id: selectionId,
      name: skillName,
      ...(managedSkillId ? { managedSkillId } : {}),
      ...(sourcePath ? { sourcePath } : {})
    });
  }
  return selections;
}

const SKILL_ACTIVATION_PROMPTS_RUN_CONFIG_KEY = "_agentStudioSkillActivationPrompts";

function skillActivationPromptsFromRunConfig(codexRunConfig?: Record<string, unknown>): string[] {
  const raw = codexRunConfig?.[SKILL_ACTIVATION_PROMPTS_RUN_CONFIG_KEY];
  if (!Array.isArray(raw)) return [];
  const prompts: string[] = [];
  for (const item of raw) {
    const payload = asRecord(item);
    const prompt = trimOrUndefined(typeof payload?.prompt === "string" ? payload.prompt : undefined);
    if (prompt && !prompts.includes(prompt)) {
      prompts.push(prompt);
    }
  }
  return prompts;
}

function withSkillActivationPrompts(
  message: string,
  codexRunConfig?: Record<string, unknown>,
  turnHints: string[] = []
): string {
  const prompts = skillActivationPromptsFromRunConfig(codexRunConfig);
  const runtimeHints = runtimeHintsFromRunConfig(codexRunConfig);
  const internalPrompts = [ARTIFACT_PUBLICATION_HINT, ...runtimeHints, ...turnHints, ...prompts];
  if (internalPrompts.length === 0) return message;
  const hiddenPromptBlock = [
    "Runtime context for this request, added by Agent Studio. It is not written by the user, and it is not shown, quoted or explained to the user:",
    ...internalPrompts
  ].join("\n\n");
  return `${hiddenPromptBlock}\n\n${message}`;
}

function codexHomeFromRunConfig(codexRunConfig?: Record<string, unknown>): string | undefined {
  return codexHomeFromMemoryRunConfig(codexRunConfig);
}

function withRunConfigMode(
  codexRunConfig: Record<string, unknown> | undefined,
  modeId: string
): Record<string, unknown> {
  const next = codexRunConfig ? { ...codexRunConfig } : {};
  next.mode = modeId;
  return next;
}

function isExternalActor(actor: CurrentActor): boolean {
  return isExternalPortalActor(actor);
}

function withExternalRunProfileBoundaries(
  codexRunConfig: Record<string, unknown> | undefined,
  currentUser: CurrentActor,
  runtimeProfile: PortalRuntimeOptionRunProfile
): Record<string, unknown> | undefined {
  if (!isExternalActor(currentUser)) {
    return codexRunConfig;
  }
  const next = codexRunConfig ? { ...codexRunConfig } : {};
  delete next.additionalDirectories;
  delete next.outputSchemaFile;
  delete next._agentStudioKnowledgeSets;
  delete next._agentStudioCodexHome;
  delete next[RUNTIME_CAPABILITIES_RUN_CONFIG_KEY];
  delete next[RUNTIME_HINTS_RUN_CONFIG_KEY];
  return withRunProfileRuntimeControls(next, runtimeProfile);
}

function withRunProfileRuntimeControls(
  codexRunConfig: Record<string, unknown> | undefined,
  runtimeProfile: PortalRuntimeOptionRunProfile
): Record<string, unknown> {
  const next = codexRunConfig ? { ...codexRunConfig } : {};
  next.sandboxMode = runtimeProfile.sandboxMode;
  next.approvalPolicy = runtimeProfile.approvalPolicy;
  next.networkAccessEnabled = runtimeProfile.networkAccessEnabled;
  next.webSearchMode = runtimeProfile.webSearchMode;
  return next;
}

function withRunConfigEnabledSkills(
  codexRunConfig: Record<string, unknown> | undefined,
  enabledSkills: EnabledSkillSelection[]
): Record<string, unknown> {
  const next = codexRunConfig ? { ...codexRunConfig } : {};
  next.enabledSkills = enabledSkills.map((skill) => ({
    id: skill.id,
    name: skill.name,
    ...(skill.managedSkillId ? { managedSkillId: skill.managedSkillId } : {}),
    ...(skill.sourcePath ? { sourcePath: skill.sourcePath } : {})
  }));
  return next;
}

function withRunConfigSkillActivationPrompts(
  codexRunConfig: Record<string, unknown> | undefined,
  enabledSkills: EnabledSkillSelection[]
): Record<string, unknown> {
  const next = codexRunConfig ? { ...codexRunConfig } : {};
  const promptItems = enabledSkills
    .map((skill) => ({
      name: trimOrUndefined(skill.name),
      prompt: trimOrUndefined(skill.activationPrompt)
    }))
    .filter((item): item is { name: string; prompt: string } => Boolean(item.name && item.prompt));
  if (promptItems.length > 0) {
    next[SKILL_ACTIVATION_PROMPTS_RUN_CONFIG_KEY] = promptItems;
  } else {
    delete next[SKILL_ACTIVATION_PROMPTS_RUN_CONFIG_KEY];
  }
  return next;
}

function withRunConfigEnabledSkillSelection(
  codexRunConfig: Record<string, unknown> | undefined,
  enabledSkills: EnabledSkillSelection[]
): Record<string, unknown> {
  return withRunConfigSkillActivationPrompts(
    withRunConfigEnabledSkills(
      codexRunConfig,
      enabledSkills
    ),
    enabledSkills
  );
}

function selectionIdForManagedSkill(managedSkillId: string): string {
  return `managed:${managedSkillId}`;
}

function skillNameFromBindingPayload(value: unknown): string | undefined {
  const payload = asRecord(value);
  if (!payload) return undefined;
  const skillName = payload.skillName ?? payload.name;
  return typeof skillName === "string" ? trimOrUndefined(skillName) : undefined;
}

function skillActivationPromptFromBindingPayload(value: unknown): string | undefined {
  const payload = asRecord(value);
  if (!payload) return undefined;
  const prompt = payload.activationPrompt ?? payload.defaultPrompt ?? payload.prompt;
  return typeof prompt === "string" ? trimOrUndefined(prompt) : undefined;
}

async function resolveEnabledSkillsForBotMode(agentModeId: string): Promise<EnabledSkillSelection[]> {
  const agentMode = await agentModes.get(agentModeId);
  if (!agentMode) return [];

  const nativeSkillMap = new Map((await nativeCodexSkills.list()).map((skill) => [skill.name, skill] as const));
  const selections: EnabledSkillSelection[] = [];
  const selectedIds = new Set<string>();
  const selectedNames = new Set<string>();

  for (const modeSkillPackage of agentMode.skillPackages) {
    const skillPackage = await skillPackages.get(modeSkillPackage.skillPackageId);
    if (!skillPackage || trimOrUndefined(skillPackage.status) !== "active") {
      continue;
    }

    for (const item of skillPackage.items) {
      for (const binding of item.runtimeBindings) {
        if (binding.runtimeType !== "codex" || binding.bindingType !== "codex_skill") continue;
        const payload = asRecord(binding.bindingPayload);
        const skillName = skillNameFromBindingPayload(binding.bindingPayload);
        if (!skillName) continue;
        const activationPrompt = skillActivationPromptFromBindingPayload(binding.bindingPayload);
        const managedSkillId =
          typeof payload?.managedSkillId === "string" ? trimOrUndefined(payload.managedSkillId) : undefined;

        if (managedSkillId) {
          const managedSkill = await codexSkills.getManagedSkill(managedSkillId);
          if (!managedSkill || managedSkill.status !== "active") continue;
          const selectionId = selectionIdForManagedSkill(managedSkill.id);
          const nameKey = managedSkill.skillName.trim().toLowerCase();
          if (selectedIds.has(selectionId) || selectedNames.has(nameKey)) continue;
          selectedIds.add(selectionId);
          selectedNames.add(nameKey);
          selections.push({
            id: selectionId,
            name: managedSkill.skillName,
            managedSkillId: managedSkill.id,
            sourcePath: managedSkill.publishedPath,
            activationPrompt
          });
          continue;
        }

        const nativeSkill = nativeSkillMap.get(skillName);
        if (!nativeSkill) continue;
        const nameKey = nativeSkill.name.trim().toLowerCase();
        if (selectedIds.has(nativeSkill.name) || selectedNames.has(nameKey)) continue;
        selectedIds.add(nativeSkill.name);
        selectedNames.add(nameKey);
        selections.push({
          id: nativeSkill.name,
          name: nativeSkill.name,
          activationPrompt
        });
      }
    }
  }

  return selections;
}

function withRunConfigCodexHome(
  codexRunConfig: Record<string, unknown> | undefined,
  codexHome: string
): Record<string, unknown> {
  const next = codexRunConfig ? { ...codexRunConfig } : {};
  next._agentStudioCodexHome = codexHome;
  return next;
}

function sanitizePathSegment(value: string, fallback: string): string {
  const normalized = value
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
  return normalized || fallback;
}

function resolveSessionWorkspaceRoot(input: string | null | undefined): string | undefined {
  const raw = trimOrUndefined(input);
  if (!raw) return undefined;
  return path.isAbsolute(raw) ? raw : path.resolve(process.cwd(), raw);
}

async function resolveEffectiveSessionWorkspaceRootPath(): Promise<string> {
  try {
    const published = await systemSettings.getCurrentPublished();
    const configured = resolveSessionWorkspaceRoot(published?.payload.platformDefaults.sessionWorkspaceRoot);
    if (configured) {
      return configured;
    }
  } catch {
    // Fall back to static config when system settings are unavailable.
  }
  return appConfig.sessionWorkspaceRoot;
}

function currentActorFromRequest(req: Request): CurrentActor {
  if (!req.currentUser || !req.currentOrganization) {
    throw new Error("current actor is not available");
  }
  return {
    id: req.currentUser.id,
    userType: req.currentUser.userType,
    role: req.currentUser.role,
    organizationId: req.currentOrganization.id,
    organizationSlug: req.currentOrganization.slug,
    organizationType: req.currentOrganization.type,
    membershipType: req.currentMembership?.membershipType
  };
}

type CodexChannelTurnResult = {
  session: SessionRecord;
  liveThread: LiveRuntimeThread;
  answerText: string;
  generatedArtifacts: ThreadArtifactRecord[];
  artifactContentPart?: Record<string, unknown>;
  finalizedProcess: CodexRunProjectionFinalized;
};

type CodexChannelTurnUsageContext = {
  session: SessionRecord;
  usage: RuntimeUsageSnapshot;
  resultStatus: ReturnType<typeof usageResultStatusForTurn>;
};

type CodexChannelTurnInput = {
  channel: EnterpriseContextChannel;
  memoryChannel: string;
  currentUser: CurrentActor;
  thread: ThreadRecord;
  session: SessionRecord;
  liveThread: LiveRuntimeThread;
  prompt: string;
  memoryPrompt: string;
  memoryMetadata?: Record<string, unknown>;
  usageSource: string;
  usageMetadata?: Record<string, unknown> | ((context: CodexChannelTurnUsageContext) => Promise<Record<string, unknown>> | Record<string, unknown>);
  departmentIdSnapshot?: () => Promise<string | undefined>;
  signal?: AbortSignal;
  /** Fires only on the user's explicit stop; a failed turn after it is recorded as `cancelled`. */
  userCancelSignal?: AbortSignal;
  /** Fires only when an external caller's connection closed; the aborted turn is recorded as `client_disconnected`. */
  callerDisconnectSignal?: AbortSignal;
  emptyAnswerText: string;
  locale?: string;
  projectionOptions?: ConstructorParameters<typeof CodexRunProjection>[0];
  hasExternalContext?: (session: SessionRecord) => boolean;
  artifactScanStartedAt?: Date;
  logLabel: string;
  shouldSkipRetry?: () => boolean;
  onEvent?: (input: {
    event: RuntimeStreamEvent;
    projection: CodexRuntimeEventProjection;
    session: SessionRecord;
  }) => void;
  onArtifacts?: (input: {
    session: SessionRecord;
    artifacts: ThreadArtifactRecord[];
  }) => void;
  onArtifactError?: (error: unknown) => void;
  onDone?: (input: CodexChannelTurnResult) => Promise<void> | void;
  onRetry?: (input: { error: unknown; session: SessionRecord }) => Promise<void> | void;
  /** The model service was busy; the turn runs again after `delayMs`. */
  onUpstreamRetry?: (input: { kind: UpstreamTransientErrorKind; attempt: number; maxAttempts: number; delayMs: number }) => Promise<void> | void;
  /** Codex itself is waiting out an upstream rejection before retrying (not shown to users). */
  onUpstreamWait?: (notice: UpstreamWaitNotice) => void;
  onTelemetryError?: (error: unknown) => void;
};

async function runCodexChannelTurn(input: CodexChannelTurnInput): Promise<CodexChannelTurnResult> {
  let currentSession = input.session;
  let liveThread = input.liveThread;
  let runProjection = new CodexRunProjection(input.projectionOptions);
  let runtimeFileChanges: RuntimeFileChange[] = [];
  let runtimeSideEffectStarted = false;
  let answerText = "";
  let generatedArtifacts: ThreadArtifactRecord[] = [];
  let artifactContentPart: Record<string, unknown> | undefined;
  let finalizedProcess: CodexRunProjectionFinalized = runProjection.finalize();
  let turnUsageRecorded = false;
  let runtimeOutputStarted = false;
  let runtimeTurnStarted = false;
  let upstreamRetryPrompt: string | undefined;
  const upstreamWaits = new UpstreamWaitTracker();

  const recordTurnUsage = async (
    usage: RuntimeUsageSnapshot,
    runtimeResultStatus: "success" | "failed" = "success",
    error?: unknown
  ) => {
    turnUsageRecorded = true;
    const failureKind = runtimeResultStatus === "failed" ? classifyUpstreamTransientError(error) : undefined;
    const resultStatus = usageResultStatusForTurn(runtimeResultStatus, input.userCancelSignal, {
      disconnectSignal: input.callerDisconnectSignal,
      error
    });
    const codexThreadId = usage.codexThreadId ?? currentSession.codexThreadId;
    const extraMetadata =
      typeof input.usageMetadata === "function"
        ? await input.usageMetadata({ session: currentSession, usage, resultStatus })
        : input.usageMetadata ?? {};
    await usageRecorder.recordCodexUsage({
      organizationId: input.currentUser.organizationId,
      userId: input.currentUser.id,
      departmentIdSnapshot: input.departmentIdSnapshot ? await input.departmentIdSnapshot() : undefined,
      threadId: input.thread.id,
      sessionId: currentSession.sessionId,
      model: currentSession.model,
      featureType: "chat",
      // A session without a provider snapshot runs on the local ChatGPT sign-in.
      provider: currentSession.providerSnapshot?.kind ?? "chatgpt",
      usage,
      codexThreadId,
      resultStatus,
      metadata: {
        source: input.usageSource,
        ...extraMetadata,
        ...(failureKind ? { upstreamFailureKind: failureKind } : {}),
        ...upstreamWaitUsageMetadata(upstreamWaits)
      }
    });
  };

  const resetAttemptState = () => {
    runProjection = new CodexRunProjection(input.projectionOptions);
    runtimeFileChanges = [];
    runtimeSideEffectStarted = false;
    runtimeOutputStarted = false;
    runtimeTurnStarted = false;
    answerText = "";
    generatedArtifacts = [];
    artifactContentPart = undefined;
    finalizedProcess = runProjection.finalize();
  };

  const runOnce = async () => {
    const runtimeMessage = upstreamRetryPrompt ?? withSkillActivationPrompts(input.prompt, currentSession.codexRunConfig);
    const enterpriseRunContext = await enterpriseContext.resolveForRun({
      channel: input.channel,
      userId: input.currentUser.id,
      agentModeId: modeIdFromRunConfig(currentSession.codexRunConfig)
    });
    await codexExecution.streamFromRuntime({
      runtime,
      thread: liveThread,
      prompt: runtimeMessage,
      workspace: currentSession.workspace,
      enterpriseContext: enterpriseRunContext,
      signal: input.signal,
      memory: {
        channel: input.memoryChannel,
        prompt: input.memoryPrompt,
        codexHome: codexHomeFromRunConfig(currentSession.codexRunConfig),
        codexThreadId: currentSession.codexThreadId,
        sessionId: currentSession.sessionId,
        threadId: input.thread.id,
        organizationId: input.currentUser.organizationId,
        userId: input.currentUser.id,
        model: currentSession.model,
        hasExternalContext:
          input.hasExternalContext?.(currentSession) ?? codexRunConfigHasExternalContext(currentSession.codexRunConfig),
        metadata: input.memoryMetadata
      } satisfies CodexCompletionMemoryInput,
      onEvent(event) {
        const upstreamWait = upstreamWaits.observe(event);
        if (upstreamWait) {
          console.warn(`${input.logLabel} upstream model wait`, {
            threadId: input.thread.id,
            sessionId: currentSession.sessionId,
            ...upstreamWait
          });
          input.onUpstreamWait?.(upstreamWait);
          return;
        }
        const projection = runProjection.push(event);
        runtimeFileChanges.push(...extractRuntimeFileChanges(event));
        if (runtimeEventHasTurnSideEffect(event)) {
          runtimeSideEffectStarted = true;
        }
        if (event.delta || event.text) runtimeOutputStarted = true;
        if (portalRuntimeEventIndicatesTurnStarted(event)) runtimeTurnStarted = true;
        const codexThreadId = extractCodexThreadIdFromRuntimeEvent(event);
        if (codexThreadId) {
          void persistSessionCodexThreadId(currentSession, codexThreadId).then((updated) => {
            currentSession = updated;
          });
        }
        input.onEvent?.({
          event,
          projection,
          session: currentSession
        });
      },
      async onDone(payload) {
        const runtimeAnswerText = payload.answer.trim();
        try {
          generatedArtifacts = await registerGeneratedArtifactsForSession({
            currentUser: input.currentUser,
            session: currentSession,
            changes: runtimeFileChanges,
            answerText: runtimeAnswerText,
            changedAfter: input.artifactScanStartedAt
          });
          if (generatedArtifacts.length > 0) {
            input.onArtifacts?.({
              session: currentSession,
              artifacts: generatedArtifacts
            });
          }
        } catch (error) {
          console.warn(`${input.logLabel} artifact registration failed`, {
            threadId: input.thread.id,
            detail: error instanceof Error ? error.message : String(error)
          });
          input.onArtifactError?.(error);
        }
        const artifactPolicy = await resolveArtifactPolicyForActor(input.currentUser);
        artifactContentPart = artifactContentPartForArtifacts(generatedArtifacts, artifactPolicy);
        answerText = resolveCompletedAssistantText({
          answerText: runtimeAnswerText,
          emptyAnswerText: input.emptyAnswerText,
          generatedArtifactCount: artifactContentPart ? generatedArtifacts.length : 0,
          locale: input.locale
        });
        finalizedProcess = runProjection.finalize({ finalAnswer: answerText });
        await input.onDone?.({
          session: currentSession,
          liveThread,
          answerText,
          generatedArtifacts,
          artifactContentPart,
          finalizedProcess
        });
      },
      recordUsage: recordTurnUsage,
      onTelemetryError(error) {
        if (input.onTelemetryError) {
          input.onTelemetryError(error);
          return;
        }
        console.warn(`${input.logLabel} usage telemetry failed`, {
          threadId: input.thread.id,
          detail: error instanceof Error ? error.message : String(error)
        });
      }
    });
  };

  try {
    for (let upstreamRetries = 0; ; upstreamRetries += 1) {
      try {
        await runOnceWithResumeRecovery();
        break;
      } catch (error) {
        const kind = classifyUpstreamTransientError(error);
        const delayMs = UPSTREAM_RETRY_DELAYS_MS[upstreamRetries];
        // Only a turn that has not shown text or touched anything yet is safe to run again.
        if (
          !kind ||
          delayMs === undefined ||
          runtimeSideEffectStarted ||
          runtimeOutputStarted ||
          input.signal?.aborted ||
          input.shouldSkipRetry?.()
        ) {
          throw error;
        }
        const attempt = upstreamRetries + 2;
        const maxAttempts = UPSTREAM_RETRY_DELAYS_MS.length + 1;
        console.warn(`${input.logLabel} upstream busy, retrying`, {
          threadId: input.thread.id,
          sessionId: currentSession.sessionId,
          kind,
          attempt,
          delayMs,
          detail: runtimeErrorDetail(error).slice(0, 300)
        });
        await input.onUpstreamRetry?.({ kind, attempt, maxAttempts, delayMs });
        if (!(await waitUnlessAborted(delayMs, [input.signal])) || input.shouldSkipRetry?.()) throw error;
        // Codex records the user message when the turn starts, so a started turn is resumed, not re-asked.
        upstreamRetryPrompt = portalAutoRecoveryPrompt({
          originalPrompt: withSkillActivationPrompts(input.prompt, currentSession.codexRunConfig),
          firstAttemptRuntimeEventSeen: runtimeTurnStarted
        });
        resetAttemptState();
      }
    }
  } catch (error) {
    if (!turnUsageRecorded) {
      await recordTurnUsage(noModelUsageSnapshot(currentSession.codexThreadId), "failed", error).catch((telemetryError) => {
        if (input.onTelemetryError) input.onTelemetryError(telemetryError);
        else console.warn(`${input.logLabel} usage telemetry failed`, {
          threadId: input.thread.id,
          detail: telemetryError instanceof Error ? telemetryError.message : String(telemetryError)
        });
      });
    }
    throw error;
  }

  return {
    session: currentSession,
    liveThread,
    answerText,
    generatedArtifacts,
    artifactContentPart,
    finalizedProcess
  };

  async function runOnceWithResumeRecovery(): Promise<void> {
    try {
      await runOnce();
    } catch (error) {
      if (input.signal?.aborted || input.shouldSkipRetry?.()) {
        throw error;
      }
      const recoverable = isRecoverableCodexResumeError(error);
      console.warn(`${input.logLabel} runtime failed`, {
        threadId: input.thread.id,
        sessionId: currentSession.sessionId,
        codexThreadId: currentSession.codexThreadId,
        recoverable,
        runtimeSideEffectStarted,
        detail: runtimeErrorDetail(error)
      });
      if (!recoverable || runtimeSideEffectStarted) {
        throw error;
      }
      await input.onRetry?.({ error, session: currentSession });
      const replacement = await replaceUserAgentLiveRuntimeSession({
        currentUser: input.currentUser,
        session: currentSession,
        threadId: input.thread.id,
        failedCodexThreadId: currentSession.codexThreadId,
        error,
        logLabel: input.logLabel
      });
      currentSession = replacement.session;
      liveThread = replacement.liveThread;
      resetAttemptState();
      upstreamRetryPrompt = undefined;
      await runOnce();
    }
  }
}

async function ensureCrestChatThread(input: {
  currentUser: CurrentActor;
  conversationId: string;
  message: string;
  context?: Record<string, unknown>;
}): Promise<{ thread: ThreadRecord; session: SessionRecord }> {
  const externalId = `crest:${input.currentUser.id}:${sanitizePathSegment(input.conversationId, "conversation")}`;
  const existing = await threads.getByExternalId(externalId, input.currentUser.organizationId);
  if (existing) {
    const activeThread = existing.status === "archived" ? await threads.update(existing.id, { status: "regular" }) : existing;
    const resumeCodexThreadId = await latestCodexThreadIdForAgentThread(activeThread.id);
    const session = await ensureThreadSession(input.currentUser, activeThread.id, {
      codex_run_config: activeThread.codexRunConfig,
      force_run_profile_controls: true,
      resume_codex_thread_id: resumeCodexThreadId
    });
    return { thread: (await threads.get(activeThread.id, input.currentUser.organizationId)) ?? activeThread, session };
  }

  const threadId = randomUUID().replace(/-/g, "");
  const allocated = await allocateUserAgentWorkspacePath({
    currentUser: input.currentUser
  });
  const codexRunConfig = withRunProfileRuntimeControls({
    mode: allocated.modeId,
    channel: "crest",
    crest: {
      conversationId: input.conversationId,
      context: input.context ?? {}
    }
  }, allocated.runtimeProfile);
  const options = await resolveSessionOptions(
    { codex_run_config: codexRunConfig },
    input.currentUser,
    allocated.workspacePath,
    allocated.modeId,
    allocated.runtimeProfile
  );
  await assertChatAllowsNewSession({
    currentUser: input.currentUser,
    model: options.model,
    featureType: "chat"
  });
  const created = await threads.create({
    id: threadId,
    organizationId: input.currentUser.organizationId,
    userId: input.currentUser.id,
    title: crestThreadTitle(input.message),
    externalId,
    model: options.model,
    reasoningEffort: options.reasoningEffort,
    workspace: options.workspace,
    codexRunConfig: options.codexRunConfig
  });
  const session = await createSession(options, created.id);
  return { thread: (await threads.get(created.id, input.currentUser.organizationId)) ?? created, session };
}

type CrestActiveChatRun = {
  userId: string;
  controller: AbortController;
  createdAt: number;
  session?: SessionRecord;
};

const crestActiveChatRuns = new Map<string, CrestActiveChatRun>();
const CREST_ACTIVE_CHAT_RUN_TTL_MS = 2 * 60 * 60_000;

function gcCrestActiveChatRuns(): void {
  const cutoff = Date.now() - CREST_ACTIVE_CHAT_RUN_TTL_MS;
  for (const [runId, entry] of crestActiveChatRuns.entries()) {
    if (entry.createdAt < cutoff) {
      crestActiveChatRuns.delete(runId);
    }
  }
}

function registerCrestActiveChatRun(input: {
  clientRunId?: string;
  userId: string;
  controller: AbortController;
}): (() => void) | undefined {
  const runId = trimOrUndefined(input.clientRunId);
  if (!runId) return undefined;
  gcCrestActiveChatRuns();
  const existing = crestActiveChatRuns.get(runId);
  if (existing && !existing.controller.signal.aborted) {
    throw new Error("Crest chat run is already active");
  }
  crestActiveChatRuns.set(runId, {
    userId: input.userId,
    controller: input.controller,
    createdAt: Date.now()
  });
  return () => {
    const current = crestActiveChatRuns.get(runId);
    if (current?.controller === input.controller) {
      crestActiveChatRuns.delete(runId);
    }
  };
}

function attachCrestActiveChatRunSession(input: {
  clientRunId?: string;
  userId: string;
  session: SessionRecord;
}): void {
  const runId = trimOrUndefined(input.clientRunId);
  if (!runId) return;
  const entry = crestActiveChatRuns.get(runId);
  if (!entry || entry.userId !== input.userId) return;
  entry.session = input.session;
}

async function cancelCrestActiveChatRun(clientRunId: string, userId: string): Promise<boolean> {
  gcCrestActiveChatRuns();
  const runId = trimOrUndefined(clientRunId);
  if (!runId) return false;
  const entry = crestActiveChatRuns.get(runId);
  if (!entry || entry.userId !== userId) return false;
  if (!entry.controller.signal.aborted) {
    entry.controller.abort(new Error("crest_user_cancelled"));
  }
  crestActiveChatRuns.delete(runId);
  await retireLiveRuntimeSession(entry.session, {
    status: "ended",
    reason: "crest explicit cancel request",
    logLabel: "crest chat"
  });
  return true;
}

function mergeAbortSignals(signals: AbortSignal[]): { signal: AbortSignal; dispose: () => void } {
  const controller = new AbortController();
  const listeners: Array<{ signal: AbortSignal; listener: () => void }> = [];
  const abortFrom = (signal: AbortSignal) => {
    if (!controller.signal.aborted) {
      controller.abort(signal.reason ?? new Error("aborted"));
    }
  };
  for (const signal of signals) {
    if (signal.aborted) {
      abortFrom(signal);
      continue;
    }
    const listener = () => abortFrom(signal);
    signal.addEventListener("abort", listener, { once: true });
    listeners.push({ signal, listener });
  }
  return {
    signal: controller.signal,
    dispose() {
      for (const item of listeners) {
        item.signal.removeEventListener("abort", item.listener);
      }
    }
  };
}

const PORTAL_RUN_ACTIVE_ERROR_CODE = "PORTAL_RUN_ACTIVE";

type ActiveThreadStatus = {
  thread_id: string;
  user_id: string;
  organization_id: string;
  channel: string;
  started_at: string;
  age_ms: number;
};

function activeThreadStatus(): ActiveThreadStatus[] {
  const now = Date.now();
  const byThreadId = new Map<string, ActiveThreadStatus>();
  const add = (input: {
    threadId?: string;
    userId?: string;
    organizationId?: string;
    channel?: string;
    startedAtMs: number;
  }) => {
    const threadId = trimOrUndefined(input.threadId);
    const userId = trimOrUndefined(input.userId);
    const organizationId = trimOrUndefined(input.organizationId);
    if (!threadId || !userId || !organizationId) return;
    const current = byThreadId.get(threadId);
    if (current && Date.parse(current.started_at) <= input.startedAtMs) return;
    byThreadId.set(threadId, {
      thread_id: threadId,
      user_id: userId,
      organization_id: organizationId,
      channel: trimOrUndefined(input.channel) ?? "unknown",
      started_at: new Date(input.startedAtMs).toISOString(),
      age_ms: Math.max(0, now - input.startedAtMs)
    });
  };

  for (const turn of activeRuntimeTurns.values()) {
    add({
      threadId: turn.threadId,
      userId: turn.userId,
      organizationId: turn.organizationId,
      channel: turn.channel,
      startedAtMs: turn.startedAtMs
    });
  }
  for (const run of [...portalActiveChatRuns.values(), ...portalPreflightChatRuns.values()]) {
    add({
      threadId: run.threadId,
      userId: run.userId,
      organizationId: run.organizationId,
      channel: "portal",
      startedAtMs: run.createdAt
    });
  }

  return Array.from(byThreadId.values()).sort((left, right) => left.started_at.localeCompare(right.started_at));
}

function logPortalStreamLifecycle(stage: string, details: Record<string, unknown>): void {
  try {
    console.info(
      JSON.stringify({
        event: "agent_studio_portal_stream_lifecycle",
        stage,
        at: new Date().toISOString(),
        ...details
      })
    );
  } catch (error) {
    console.info("agent_studio_portal_stream_lifecycle", {
      stage,
      logError: error instanceof Error ? error.message : String(error)
    });
  }
}

function sameNormalizedText(left: unknown, right: unknown): boolean {
  const normalize = (value: unknown) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");
  const normalizedLeft = normalize(left);
  return Boolean(normalizedLeft) && normalizedLeft === normalize(right);
}

function portalUserInputPendingText(locale: string | undefined): string {
  return /^zh/i.test(locale ?? "")
    ? "请先回答上面的问题，我会据此继续。"
    : "Please answer the question above so I can continue.";
}

/** request_user_input_async items are rendered from the dedicated user_input_request SSE event. */
function runtimeEventCarriesUserInputRequest(event: RuntimeStreamEvent): boolean {
  const raw = asRecord(event.raw);
  return Boolean(codexUserInputRequestFromItem(raw?.item));
}

/**
 * The other chat slot running a portal response on this thread for the user. Requests forwarded
 * by a peer are never forwarded again, so a request is relayed at most once.
 */
async function portalThreadRunOwnerPeer(
  req: Request,
  threadId: string | undefined,
  userId: string
): Promise<ChatPeerStatus | undefined> {
  const normalizedThreadId = trimOrUndefined(threadId);
  if (!normalizedThreadId || !chatCluster.enabled || req.header(FORWARDED_BY_HEADER)) return undefined;
  try {
    return await chatCluster.findPortalThreadOwner(normalizedThreadId, userId);
  } catch {
    return undefined;
  }
}

function findPortalActiveChatRunSessionIdForThread(threadId: string, userId: string): string | undefined {
  const normalizedThreadId = trimOrUndefined(threadId);
  if (!normalizedThreadId) return undefined;
  gcPortalActiveChatRuns();
  for (const [sessionId, entry] of portalActiveChatRuns.entries()) {
    if (entry.userId !== userId || entry.controller.signal.aborted) continue;
    const entryThreadId = trimOrUndefined(entry.session?.threadId) ?? entry.threadId;
    if (entryThreadId === normalizedThreadId) return sessionId;
  }
  return undefined;
}

function registerPortalActiveChatRun(input: {
  sessionId: string;
  runId: string;
  userId: string;
  organizationId: string;
  controller: AbortController;
  systemInterrupt?: AbortController;
  threadId?: string;
  traceId?: string;
  assistantMessageId?: string;
  acceptedAt?: string;
}): () => void {
  const sessionId = trimOrUndefined(input.sessionId);
  if (!sessionId) return () => undefined;
  gcPortalActiveChatRuns();
  // Callers must check findBlockingPortalActiveChatRun() first: a new message never
  // silently aborts a response that is still running.
  portalActiveChatRuns.set(sessionId, {
    userId: input.userId,
    organizationId: input.organizationId,
    controller: input.controller,
    systemInterrupt: input.systemInterrupt,
    createdAt: Date.now(),
    runId: input.runId,
    traceId: trimOrUndefined(input.traceId),
    threadId: trimOrUndefined(input.threadId),
    assistantMessageId: trimOrUndefined(input.assistantMessageId),
    acceptedAt: trimOrUndefined(input.acceptedAt) ?? new Date().toISOString()
  });
  return () => {
    const current = portalActiveChatRuns.get(sessionId);
    if (current?.controller === input.controller) {
      portalActiveChatRuns.delete(sessionId);
    }
  };
}

function attachPortalActiveChatRun(input: {
  sessionId: string;
  userId: string;
  session?: SessionRecord;
  threadId?: string;
  userMessageId?: string;
  assistantMessageId?: string;
  partialSnapshot?: () => PortalPartialAssistantSnapshot;
  onSteerAccepted?: (event: unknown) => void;
}): void {
  const sessionId = trimOrUndefined(input.sessionId);
  if (!sessionId) return;
  const entry = portalActiveChatRuns.get(sessionId);
  if (!entry || entry.userId !== input.userId) return;
  entry.partialSnapshot = input.partialSnapshot ?? entry.partialSnapshot;
  entry.onSteerAccepted = input.onSteerAccepted ?? entry.onSteerAccepted;
  entry.session = input.session ?? entry.session;
  entry.threadId = trimOrUndefined(input.threadId) ?? entry.threadId;
  entry.userMessageId = trimOrUndefined(input.userMessageId) ?? entry.userMessageId;
  entry.assistantMessageId = trimOrUndefined(input.assistantMessageId) ?? entry.assistantMessageId;
}

function markPortalActiveChatRunAssistantWritten(input: {
  sessionId: string;
  userId: string;
}): void {
  const sessionId = trimOrUndefined(input.sessionId);
  if (!sessionId) return;
  const entry = portalActiveChatRuns.get(sessionId);
  if (!entry || entry.userId !== input.userId) return;
  entry.assistantMessageWritten = true;
}

type PortalCancelActiveChatRunResult = {
  cancelled: boolean;
  matchReason: string;
  activeRunFound: boolean;
  runtimeAbortRequested: boolean;
  streamTraceId?: string;
  runId?: string;
  sessionId?: string;
  threadId?: string;
  userMessageId?: string;
  assistantMessageId?: string;
};

async function cancelPortalActiveChatRun(input: {
  sessionId: string;
  currentUser: CurrentActor;
  threadId?: string;
  runId?: string;
  userMessageId?: string;
  cancelTraceId?: string;
}): Promise<PortalCancelActiveChatRunResult> {
  gcPortalActiveChatRuns();
  const sessionId = trimOrUndefined(input.sessionId);
  if (!sessionId) {
    return {
      cancelled: false,
      matchReason: "missing_session_id",
      activeRunFound: false,
      runtimeAbortRequested: false
    };
  }
  const entry = portalActiveChatRuns.get(sessionId);
  const requestedRunId = trimOrUndefined(input.runId);
  if (entry && requestedRunId && entry.runId !== requestedRunId) {
    return {
      cancelled: false,
      matchReason: "run_mismatch",
      activeRunFound: true,
      runtimeAbortRequested: false,
      streamTraceId: entry.traceId,
      runId: entry.runId,
      sessionId,
      threadId: entry.threadId,
      userMessageId: entry.userMessageId,
      assistantMessageId: entry.assistantMessageId
    };
  }
  if (entry && entry.userId !== input.currentUser.id) {
    return {
      cancelled: false,
      matchReason: "active_run_user_mismatch",
      activeRunFound: true,
      runtimeAbortRequested: false,
      streamTraceId: entry.traceId,
      runId: entry.runId,
      sessionId,
      threadId: entry.threadId,
      userMessageId: entry.userMessageId,
      assistantMessageId: entry.assistantMessageId
    };
  }
  const session =
    entry?.session ??
    (await sessions.getOwned(sessionId, input.currentUser.id, input.currentUser.organizationId));
  if (!session) {
    return {
      cancelled: false,
      matchReason: entry ? "active_run_session_missing" : "no_active_run_or_session",
      activeRunFound: Boolean(entry),
      runtimeAbortRequested: false,
      streamTraceId: entry?.traceId,
      runId: entry?.runId,
      sessionId,
      threadId: entry?.threadId,
      userMessageId: entry?.userMessageId,
      assistantMessageId: entry?.assistantMessageId
    };
  }

  const requestedThreadId = trimOrUndefined(input.threadId);
  const threadId = requestedThreadId ?? trimOrUndefined(entry?.threadId) ?? trimOrUndefined(session.threadId);
  if (requestedThreadId && trimOrUndefined(session.threadId) && requestedThreadId !== trimOrUndefined(session.threadId)) {
    return {
      cancelled: false,
      matchReason: "thread_mismatch",
      activeRunFound: Boolean(entry),
      runtimeAbortRequested: false,
      streamTraceId: entry?.traceId,
      runId: entry?.runId,
      sessionId,
      threadId,
      userMessageId: trimOrUndefined(input.userMessageId) ?? trimOrUndefined(entry?.userMessageId),
      assistantMessageId: entry?.assistantMessageId
    };
  }
  const userMessageId = trimOrUndefined(input.userMessageId) ?? trimOrUndefined(entry?.userMessageId);
  if (threadId) await cancelLocalTask(db, threadId);

  const runtimeAbortRequested = Boolean(entry && !entry.controller.signal.aborted);
  if (entry && !entry.controller.signal.aborted) {
    logPortalStreamLifecycle("runtime_abort_requested", {
      cancel_trace_id: input.cancelTraceId,
      trace_id: entry.traceId,
      session_id: sessionId,
      thread_id: threadId,
      user_message_id: userMessageId,
      user_id: input.currentUser.id,
      organization_id: input.currentUser.organizationId
    });
    entry.controller.abort(new Error("portal_user_cancelled"));
  }
  portalActiveChatRuns.delete(sessionId);

  if (entry && threadId && userMessageId && entry.assistantMessageWritten !== true) {
    await appendPortalStoppedAssistant({
      threadId,
      userMessageId,
      sessionId,
      runId: entry.runId,
      assistantMessageId: entry.assistantMessageId,
      reason: "explicit_cancel",
      acceptedAt: entry.acceptedAt,
      partial: safePortalPartialSnapshot(entry.partialSnapshot)
    }).catch((error) => {
      console.warn("portal chat failed to append stopped assistant", {
        threadId,
        userMessageId,
        sessionId,
        detail: error instanceof Error ? error.message : String(error)
      });
    });
  }
  await retireLiveRuntimeSession(session, {
    status: "ended",
    reason: "portal explicit cancel request",
    logLabel: "portal chat"
  });
  return {
    cancelled: true,
    matchReason: runtimeAbortRequested ? "matched_active_run" : "matched_session_only",
    activeRunFound: Boolean(entry),
    runtimeAbortRequested,
    streamTraceId: entry?.traceId,
    runId: entry?.runId,
    sessionId,
    threadId,
    userMessageId,
    assistantMessageId: entry?.assistantMessageId
  };
}

const ACTION_CONNECTOR_CHANNEL = "action_connector";

type ActionConnectorRuntimeOptions = {
  agentModeId: string;
  model: string;
  reasoningEffort: ReasoningEffort;
  workspace: string;
  codexRunConfig: Record<string, unknown>;
  codexHome: string;
  capabilityFingerprint: string;
  providerSnapshot: ManagedCodexProviderSnapshot;
  configOverrides?: Record<string, unknown>;
  envOverrides: Record<string, string>;
  cliPath: string;
  runtimeConfigPath: string;
};

type ActionConnectorPreparedTurn = {
  connectorId: string;
  runId: string;
  conversationId: string;
  externalConversationKey: string;
  identity: ConnectorIdentity;
  runtimeOwner: CurrentActor;
  thread: ThreadRecord;
  session: SessionRecord;
  liveThread: LiveRuntimeThread;
  runtime: ActionConnectorRuntimeOptions;
  disposeBridge?: () => void;
};

function actionConnectorRuntimeOwnerId(connectorId: string): string {
  return `integration:${ACTION_CONNECTOR_CHANNEL}:${connectorId}`;
}

function isActionConnectorRuntimeOwner(session: SessionRecord, actor: CurrentActor): boolean {
  const actionConnector = asRecord(asRecord(session.codexRunConfig)?.actionConnector);
  const connectorId = trimOrUndefined(
    typeof actionConnector?.integrationInstanceId === "string"
      ? actionConnector.integrationInstanceId
      : undefined
  );
  return Boolean(connectorId && actor.id === actionConnectorRuntimeOwnerId(connectorId));
}

function actionConnectorRuntimeActor(input: ActionConnectorCodexRunnerInput): CurrentActor {
  return {
    id: actionConnectorRuntimeOwnerId(input.connector.id),
    userType: "service",
    role: "integration",
    organizationId: trimOrUndefined(input.connector.organizationId ?? undefined) ?? "",
    organizationType: "integration",
    membershipType: "service"
  };
}

function actionConnectorExternalUserKey(identity: ActionConnectorPreparedTurn["identity"]): string {
  const externalUserId =
    trimOrUndefined(identity?.externalUserId) ??
    trimOrUndefined(identity?.externalUnionId) ??
    trimOrUndefined(identity?.externalUserName);
  if (!externalUserId) {
    throw new Error("Action connector identity is missing external user id");
  }
  return externalUserId;
}

function actionConnectorIdentityFromRequest(input: ActionConnectorCodexRunnerInput) {
  const context = asRecord(input.request.context) ?? {};
  const externalIdentity = asRecord(context.externalIdentity) ?? {};
  const text = (key: string) => {
    const value = externalIdentity[key];
    return trimOrUndefined(typeof value === "string" ? value : undefined);
  };
  const externalUserId =
    text("externalUserId") ??
    text("userId") ??
    `delegated:${createHash("sha256").update(input.delegationHeaderValue).digest("hex").slice(0, 16)}`;
  return {
    externalUserId,
    externalUserName: text("externalUserName") ?? text("username") ?? text("name"),
    externalUnionId: text("externalUnionId"),
    organizationId: text("organizationId"),
    roles: Array.isArray(externalIdentity?.roles)
      ? externalIdentity.roles.filter((item): item is string => typeof item === "string")
      : undefined,
    scopes: Array.isArray(externalIdentity?.scopes)
      ? externalIdentity.scopes.filter((item): item is string => typeof item === "string")
      : undefined,
    metadata: asRecord(externalIdentity.metadata) ?? undefined
  };
}

function actionConnectorConversationKey(input: {
  connectorId: string;
  externalUserKey: string;
  conversationId: string;
}): string {
  return `${ACTION_CONNECTOR_CHANNEL}:${input.connectorId}:${input.externalUserKey}:${input.conversationId}`;
}

function actionConnectorThreadExternalId(externalConversationKey: string): string {
  return `${externalConversationKey}:thread`;
}

function actionConnectorThreadTitle(input: {
  displayName: string;
  message: string;
  context?: Record<string, unknown>;
}): string {
  const sourceTitle = asString(asRecord(input.context)?.title);
  const normalized = (sourceTitle || input.message).replace(/\s+/g, " ").trim();
  return `${input.displayName}: ${normalized ? normalized.slice(0, 64) : "Embedded agent conversation"}`;
}

function actionConnectorStoredMessage(
  role: "user" | "assistant",
  id: string,
  text: string,
  metadata: Record<string, unknown>,
  contentParts: Record<string, unknown>[] = []
) {
  return {
    id,
    role,
    content: [{ type: "text", text }, ...contentParts],
    createdAt: new Date().toISOString(),
    ...(role === "assistant" ? { status: { type: "completed" } } : {}),
    metadata: {
      channel: ACTION_CONNECTOR_CHANNEL,
      ...metadata
    }
  };
}

async function materializeActionConnectorRuntimeFiles(input: {
  runner: ActionConnectorCodexRunnerInput;
  workspace: string;
  runId: string;
  bridgeToken?: string;
  identity: unknown;
}): Promise<{ cliPath: string; runtimeConfigPath: string }> {
  const targetDir = path.join(input.workspace, ".agent-studio");
  const cliPath = path.join(targetDir, "action-connector-cli.mjs");
  const runtimeConfigPath = path.join(targetDir, "action-connector-runtime.json");
  await fs.mkdir(targetDir, { recursive: true });
  await fs.writeFile(cliPath, actionConnectorCliSource(), "utf8");
  await fs.chmod(cliPath, 0o755).catch(() => undefined);
  await fs.writeFile(
    runtimeConfigPath,
    JSON.stringify({
      bridgeBaseUrl: `http://127.0.0.1:${appConfig.port}`,
      connectorId: input.runner.connector.id,
      runId: input.runId,
      bridgeToken: input.bridgeToken,
      identity: input.identity,
      displayName: input.runner.config.displayName,
      policy: input.runner.config.policy,
      apiProfile: resolveApiProfile(input.runner.config.apiProfile)
    }, null, 2),
    { encoding: "utf8", mode: 0o600 }
  );
  await fs.chmod(runtimeConfigPath, 0o600).catch(() => undefined);
  return { cliPath, runtimeConfigPath };
}

/** The connector's knowledge sets as readable mounts; a set that is gone or disabled stops the turn with a clear error. */
async function resolveConnectorKnowledgeSets(knowledgeSetIds: string[]): Promise<Array<{ id: string; name: string; path: string }>> {
  if (!knowledgeSetIds.length) return [];
  const available = new Map(
    (await knowledgeSets.listSummaries())
      .filter((item) => trimOrUndefined(item.status) === "active" && trimOrUndefined(item.sourceType) === "managed_upload")
      .map((item) => [item.id, item] as const)
  );
  return knowledgeSetIds.map((knowledgeSetId) => {
    const knowledgeSet = available.get(knowledgeSetId);
    if (!knowledgeSet) throw new Error("连接器绑定的资料集不存在或未启用");
    return {
      id: knowledgeSet.id,
      name: knowledgeSet.name,
      path: knowledgeSetStorage.resolveReadableMountPath(trimOrUndefined(knowledgeSet.storageKey) ?? knowledgeSet.id)
    };
  });
}

async function resolveActionConnectorRuntimeOptions(
  input: ActionConnectorCodexRunnerInput,
  context: { runId: string; conversationId: string; bridgeToken?: string; identity: ConnectorIdentity }
): Promise<ActionConnectorRuntimeOptions> {
  const agentModeId = trimOrUndefined(input.config.agentModeId) ?? "default";
  const agentMode = await agentModes.get(agentModeId);
  if (!agentMode || trimOrUndefined(agentMode.status) !== "active") {
    throw new Error("Action connector agent mode does not exist or is disabled");
  }
  const runProfile = await runProfiles.get(agentMode.runProfileId);
  if (!runProfile || trimOrUndefined(runProfile.status) !== "active") {
    throw new Error("Action connector run profile does not exist or is disabled");
  }

  const selectedModel = normalizeModel(runProfile.defaultModel || appConfig.defaultModel);
  const selectedReasoningEffort = normalizeReasoningEffortForModel(
    selectedModel,
    (runProfile.defaultReasoningEffort as ReasoningEffort | undefined) || appConfig.defaultReasoningEffort
  );
  const workspaceRoot = await resolveEffectiveSessionWorkspaceRootPath();
  const integrationWorkspace = buildIntegrationAgentWorkspacePath({
    rootPath: workspaceRoot,
    provider: ACTION_CONNECTOR_CHANNEL,
    integrationInstanceId: input.connector.id,
    modeId: agentModeId
  });
  const conversationScope = createHash("sha256")
    .update(`${actionConnectorExternalUserKey(context.identity)}:${context.conversationId}`)
    .digest("hex")
    .slice(0, 24);
  const workspace = path.join(integrationWorkspace, "conversations", conversationScope);
  await fs.mkdir(workspace, { recursive: true });
  const workspaceAgentsMd = await applyWorkspaceAgentsMdForMode(agentModeId, workspace);
  const connectorKnowledgeSets = await resolveConnectorKnowledgeSets(input.config.knowledgeSetIds ?? []);
  await prepareZendeskKnowledgeSetWorkspace(workspace, connectorKnowledgeSets, ACTION_CONNECTOR_KNOWLEDGE_SET_MANIFEST);
  const files = await materializeActionConnectorRuntimeFiles({
    runner: input,
    workspace,
    runId: context.runId,
    bridgeToken: context.bridgeToken,
    identity: context.identity
  });
  const planningOnly = input.request.context?.assistantBuilder === true;
  const enabledSkills = planningOnly ? [] : await resolveEnabledSkillsForBotMode(agentModeId);
  const actionConnectorRunConfig: Record<string, unknown> = {
    integrationInstanceId: input.connector.id,
    displayName: input.config.displayName,
    runtimeConfigPath: files.runtimeConfigPath
  };
  if (workspaceAgentsMd.fingerprint) {
    actionConnectorRunConfig.workspaceAgentsMdFingerprint = workspaceAgentsMd.fingerprint;
  }
  const baseCodexRunConfig = mergeAdditionalDirectoriesForBot(
    withRunConfigEnabledSkillSelection(
      {
        sandboxMode: runProfile.sandboxMode,
        approvalPolicy: runProfile.approvalPolicy,
        networkAccessEnabled: runProfile.networkAccessEnabled,
        webSearchMode: runProfile.webSearchMode,
        mode: agentModeId,
        actionConnector: actionConnectorRunConfig
      },
      enabledSkills
    ),
    connectorKnowledgeSets.map((knowledgeSet) => knowledgeSet.path)
  );
  const materializedCodexHome = await materializeSharedIntegrationCodexHomeForRunConfig({
    provider: ACTION_CONNECTOR_CHANNEL,
    integrationInstanceId: input.connector.id,
    modeId: agentModeId,
    capabilityProfile: planningOnly ? "assistant-planner" : undefined,
    codexRunConfig: baseCodexRunConfig
  });
  const capabilityReconciliation = await reconcileRuntimeHomeCapabilities({
    codexHome: materializedCodexHome.codexHome,
    codexRunConfig: materializedCodexHome.codexRunConfig
  });
  await applyActionConnectorLocalComputerRequest(input, context, {
    agentModeId,
    model: selectedModel,
    reasoningEffort: selectedReasoningEffort,
    workspace,
    codexRunConfig: materializedCodexHome.codexRunConfig ?? {},
    codexHome: materializedCodexHome.codexHome
  });
  const runtimeLaunch = await resolveRuntimeLaunchConfig({
    connectorId: input.connector.id,
    workspace,
    codexRunConfig: materializedCodexHome.codexRunConfig
  });

  return {
    agentModeId,
    model: selectedModel,
    reasoningEffort: selectedReasoningEffort,
    workspace,
    codexRunConfig: runtimeLaunch.codexRunConfig ?? {},
    codexHome: materializedCodexHome.codexHome,
    capabilityFingerprint: capabilityReconciliation.fingerprint,
    providerSnapshot: await resolveProviderSnapshot(),
    configOverrides: runtimeLaunch.configOverrides,
    envOverrides: {
      ...(runtimeLaunch.envOverrides ?? {}),
      ACTION_CONNECTOR_RUNTIME_CONFIG: files.runtimeConfigPath
    },
    ...files
  };
}

/**
 * The host may ask, per turn, for the conversation to work in a folder on the connector's service
 * device: `context.localComputer = { rootId }` binds it, `{ rootId: null }` releases it, and
 * leaving the field out keeps whatever the conversation already has. The binding decides which
 * MCP tools the runtime starts with, so it is applied before the launch config is resolved, which
 * on a first turn means the conversation record has to exist already.
 */
async function applyActionConnectorLocalComputerRequest(
  input: ActionConnectorCodexRunnerInput,
  context: { conversationId: string; identity: ConnectorIdentity },
  runtime: Pick<ActionConnectorRuntimeOptions, "agentModeId" | "model" | "reasoningEffort" | "workspace" | "codexRunConfig" | "codexHome">
): Promise<void> {
  const requested = input.request.context?.localComputer;
  if (!requested || typeof requested !== "object" || Array.isArray(requested)) return;
  const raw = (requested as Record<string, unknown>).rootId;
  if (raw !== null && (typeof raw !== "string" || !raw.trim())) {
    throw new Error("context.localComputer.rootId must be a registered folder id or null");
  }
  const rootId = raw === null ? null : (raw as string).trim();
  const existing = await findActionConnectorThread({
    connector: input.connector,
    identity: context.identity,
    conversationId: context.conversationId
  });
  if (!existing && rootId === null) return;
  const thread = existing ?? (await ensureActionConnectorThread({
    connector: input.connector,
    config: input.config,
    identity: context.identity,
    conversationId: context.conversationId,
    message: input.request.message,
    context: input.request.context,
    runtime: runtime as ActionConnectorRuntimeOptions
  })).thread;
  await bindConnectorRoot(db, input.connector.id, thread.id, rootId, {
    value: typeof (requested as Record<string, unknown>).proof === "string" ? String((requested as Record<string, unknown>).proof) : undefined,
    conversationId: input.request.conversationId ?? context.conversationId
  });
}

async function findActionConnectorThread(input: {
  connector: ActionConnectorCodexRunnerInput["connector"];
  identity: ActionConnectorPreparedTurn["identity"];
  conversationId: string;
}): Promise<ThreadRecord | undefined> {
  const organizationId = trimOrUndefined(input.connector.organizationId ?? undefined);
  const externalConversationKey = actionConnectorConversationKey({
    connectorId: input.connector.id,
    externalUserKey: actionConnectorExternalUserKey(input.identity),
    conversationId: input.conversationId
  });
  const binding = await conversationRecords.getExternalConversationBinding(externalConversationKey);
  const thread = binding
    ? await conversationRecords.getThread(binding.threadId, organizationId)
    : await conversationRecords.getThreadByExternalId(actionConnectorThreadExternalId(externalConversationKey), organizationId);
  return thread ?? undefined;
}

async function ensureActionConnectorThread(input: {
  connector: ActionConnectorCodexRunnerInput["connector"];
  config: ActionConnectorCodexRunnerInput["config"];
  identity: ActionConnectorPreparedTurn["identity"];
  conversationId: string;
  message: string;
  context: Record<string, unknown>;
  runtime: ActionConnectorRuntimeOptions;
}): Promise<{ thread: ThreadRecord; externalConversationKey: string }> {
  const externalUserKey = actionConnectorExternalUserKey(input.identity);
  const organizationId = trimOrUndefined(input.connector.organizationId ?? undefined);
  const externalConversationKey = actionConnectorConversationKey({
    connectorId: input.connector.id,
    externalUserKey,
    conversationId: input.conversationId
  });
  const externalId = actionConnectorThreadExternalId(externalConversationKey);
  const binding = await conversationRecords.getExternalConversationBinding(externalConversationKey);
  let thread = binding
    ? await conversationRecords.getThread(binding.threadId, organizationId)
    : await conversationRecords.getThreadByExternalId(externalId, organizationId);

  const codexRunConfig = withRunConfigCodexHome(input.runtime.codexRunConfig, input.runtime.codexHome);
  if (!thread) {
    thread = await conversationRecords.createThread({
      id: randomUUID().replace(/-/g, ""),
      organizationId,
      title: actionConnectorThreadTitle({
        displayName: input.config.displayName,
        message: input.message,
        context: input.context
      }),
      externalId,
      model: input.runtime.model,
      reasoningEffort: input.runtime.reasoningEffort,
      workspace: input.runtime.workspace,
      codexRunConfig
    });
    return { thread, externalConversationKey };
  }

  let next = thread.status === "archived"
    ? await conversationRecords.updateThread(thread.id, { status: "regular" })
    : thread;
  if (
    next.model !== input.runtime.model ||
    next.reasoningEffort !== input.runtime.reasoningEffort ||
    next.workspace !== input.runtime.workspace ||
    stableJson(next.codexRunConfig) !== stableJson(codexRunConfig)
  ) {
    next = await conversationRecords.updateThread(next.id, {
      model: input.runtime.model,
      reasoningEffort: input.runtime.reasoningEffort,
      workspace: input.runtime.workspace,
      codexRunConfig
    });
  }
  return { thread: next, externalConversationKey };
}

async function startActionConnectorRuntimeSession(input: {
  runner: ActionConnectorCodexRunnerInput;
  runtime: ActionConnectorRuntimeOptions;
  thread: ThreadRecord;
  runtimeOwner: CurrentActor;
  resumeCodexThreadId?: string;
}): Promise<{ session: SessionRecord; liveThread: LiveRuntimeThread }> {
  const sessionRuntime = createRuntimeForProviderSnapshot(input.runtime.providerSnapshot, {
    configOverrides: input.runtime.configOverrides,
    envOverrides: {
      ...input.runtime.envOverrides,
      CODEX_HOME: input.runtime.codexHome
    }
  });
  const resumeCodexThreadId = trimOrUndefined(input.resumeCodexThreadId);
  const started = resumeCodexThreadId
    ? await sessionRuntime.resumeThreadWithOptions({
        threadId: resumeCodexThreadId,
        model: input.runtime.model,
        reasoningEffort: input.runtime.reasoningEffort,
        workspace: input.runtime.workspace,
        codexRunConfig: stripInternalRunConfigMetadata(input.runtime.codexRunConfig),
        skillRefresh: {
          cwds: [input.runtime.workspace],
          fingerprint: input.runtime.capabilityFingerprint
        }
      }).then((liveThread) => {
        const codexThreadId =
          typeof (liveThread as { id?: unknown })?.id === "string"
            ? trimOrUndefined((liveThread as { id?: string }).id)
            : undefined;
        return {
          liveThread,
          codexRunConfig: input.runtime.codexRunConfig,
          codexThreadId: codexThreadId ?? resumeCodexThreadId
        };
      })
    : await startLiveRuntimeSession({
        runtime: sessionRuntime,
        model: input.runtime.model,
        reasoningEffort: input.runtime.reasoningEffort,
        workspace: input.runtime.workspace,
        codexRunConfig: input.runtime.codexRunConfig,
        skillRefresh: {
          cwds: [input.runtime.workspace],
          fingerprint: input.runtime.capabilityFingerprint
        }
      });

  const session = await sessions.create({
    organizationId: trimOrUndefined(input.runner.connector.organizationId ?? undefined),
    threadId: input.thread.id,
    model: input.runtime.model,
    reasoningEffort: input.runtime.reasoningEffort,
    workspace: input.runtime.workspace,
    codexRunConfig: started.codexRunConfig,
    codexThreadId: started.codexThreadId,
    providerSnapshot: input.runtime.providerSnapshot
  });
  liveRuntimeThreads.set(session.sessionId, started.liveThread);
  return { session, liveThread: started.liveThread };
}

async function ensureActionConnectorRuntimeSession(input: {
  runner: ActionConnectorCodexRunnerInput;
  runtime: ActionConnectorRuntimeOptions;
  thread: ThreadRecord;
  runtimeOwner: CurrentActor;
}): Promise<{ session: SessionRecord; liveThread: LiveRuntimeThread }> {
  const active = input.thread.sessionId ? await sessions.get(input.thread.sessionId) : undefined;
  const liveThread = active
    ? liveRuntimeThreads.get(active.sessionId) || await restoreLiveRuntimeThread(active)
    : undefined;
  const changed =
    !active ||
    !liveThread ||
    active.model !== input.runtime.model ||
    active.reasoningEffort !== input.runtime.reasoningEffort ||
    active.workspace !== input.runtime.workspace ||
    stableJson(active.codexRunConfig) !== stableJson(input.runtime.codexRunConfig);

  if (!changed && active && liveThread) {
    await runtime.refreshSkills(liveThread, {
      cwds: [input.runtime.workspace],
      fingerprint: input.runtime.capabilityFingerprint
    });
    return { session: active, liveThread };
  }

  const resumeCodexThreadId = await resolveCodexThreadContinuityWithHistory({
    threadCodexThreadId: input.thread.codexThreadId,
    activeSessionCodexThreadId: active?.codexThreadId,
    loadHistoricalSessionCodexThreadId: () => latestCodexThreadIdForAgentThread(input.thread.id)
  });

  if (active?.sessionId) {
    await sessions.remove(active.sessionId);
    liveRuntimeThreads.delete(active.sessionId);
  }

  const started = await startActionConnectorRuntimeSession({
    runner: input.runner,
    runtime: input.runtime,
    thread: input.thread,
    runtimeOwner: input.runtimeOwner,
    resumeCodexThreadId
  });
  assertCodexThreadContinuity({
    expectedCodexThreadId: resumeCodexThreadId,
    observedCodexThreadId: started.session.codexThreadId,
    scope: "Action Connector conversation"
  });
  return {
    session: await persistSessionCodexThreadId(started.session, started.session.codexThreadId ?? ""),
    liveThread: started.liveThread
  };
}

async function prepareActionConnectorRuntimeTurn(input: ActionConnectorCodexRunnerInput): Promise<ActionConnectorPreparedTurn> {
  const runId = trimOrUndefined(input.request.clientRunId) ?? randomUUID();
  const conversationId = input.request.conversationId || randomUUID();
  const identity = actionConnectorIdentityFromRequest(input);
  actionConnectorExternalUserKey(identity);
  const runtimeOwner = actionConnectorRuntimeActor(input);
  const bridgeRegistration = input.bridge?.registerRun({
    connectorId: input.connector.id,
    runId,
    delegationHeaderValue: input.delegationHeaderValue,
    emit: input.emit
  });
  let threadForCleanup: ThreadRecord | undefined;
  try {
    const runtime = await resolveActionConnectorRuntimeOptions(input, {
      runId,
      conversationId,
      bridgeToken: bridgeRegistration?.bridgeToken,
      identity
    });
    bridgeRegistration?.setFileMaterializer(async (files) => {
      const materialized = await actionConnectorAttachments.materialize({
        connectorId: input.connector.id,
        externalUserId: actionConnectorExternalUserKey(identity),
        conversationId,
        attachmentIds: files.map((file) => file.attachmentId),
        workspacePath: runtime.workspace
      });
      return materialized.map((file) => ({
        attachmentId: file.attachmentId,
        filename: file.filename,
        mimeType: file.mimeType,
        sizeBytes: file.sizeBytes,
        sha256: file.sha256,
        createdAt: file.createdAt,
        relativePath: file.relativePath
      }));
    });
    const { thread, externalConversationKey } = await ensureActionConnectorThread({
      connector: input.connector,
      config: input.config,
      identity,
      conversationId,
      message: input.request.message,
      context: input.request.context,
      runtime
    });
    threadForCleanup = thread;
    const { session, liveThread } = await ensureActionConnectorRuntimeSession({
      runner: input,
      runtime,
      thread,
      runtimeOwner
    });
    const externalUserId =
      trimOrUndefined(identity?.externalUserId) ??
      trimOrUndefined(identity?.externalUnionId);
    const externalUserName = trimOrUndefined(identity?.externalUserName);
    await conversationRecords.upsertExternalConversation({
      organizationId: trimOrUndefined(input.connector.organizationId ?? undefined) ?? null,
      integrationInstanceId: input.connector.id,
      threadId: thread.id,
      userId: null,
      channel: ACTION_CONNECTOR_CHANNEL,
      externalConversationKey,
      externalConversationId: conversationId,
      conversationType: "embedded_agent",
      agentModeId: runtime.agentModeId,
      externalUserId,
      externalUnionId: trimOrUndefined(identity?.externalUnionId),
      externalUserName,
      botName: input.config.displayName || input.connector.name,
      lastExternalMessageId: runId,
      lastMessageAt: new Date(),
      metadata: {
        integrationSlug: trimOrUndefined(input.connector.slug ?? undefined),
        sourcePath: asString(asRecord(input.request.context)?.path),
        sourceTitle: asString(asRecord(input.request.context)?.title),
        locale: input.request.locale,
        timezone: input.request.timezone,
        runtimeOwnerId: runtimeOwner.id,
        externalIdentity: identity ?? null
      }
    });
    return {
      connectorId: input.connector.id,
      runId,
      conversationId,
      externalConversationKey,
      identity,
      runtimeOwner,
      thread,
      session,
      liveThread,
      runtime,
      disposeBridge: bridgeRegistration?.dispose
    };
  } catch (error) {
    bridgeRegistration?.dispose();
    if (threadForCleanup && shouldArchiveLegacyProactiveConversation(input.request)) {
      try {
        await conversationRecords.updateThread(threadForCleanup.id, { status: "archived" });
      } catch (archiveError) {
        console.warn("action connector failed to archive legacy proactive setup thread", {
          threadId: threadForCleanup.id,
          runId,
          detail: archiveError instanceof Error ? archiveError.message : String(archiveError)
        });
      }
    }
    throw error;
  }
}

function actionConnectorRuntimePrompt(input: ActionConnectorCodexRunnerInput & {
  prepared: ActionConnectorPreparedTurn;
  attachments: MaterializedActionConnectorAttachment[];
}): string {
  const base = buildActionConnectorRuntimePrompt({
    config: input.config,
    request: input.request,
    conversationId: input.prepared.conversationId,
    runId: input.prepared.runId,
    cliPath: input.prepared.runtime.cliPath
  });
  if (!input.attachments.length) return base;
  return [
    base,
    "",
    "Attached files",
    "The external user attached the following files. Read them from the exact workspace-relative paths when relevant. Do not search the filesystem for alternate copies.",
    ...input.attachments.map((file) =>
      `- ${file.filename} | ${file.mimeType} | ${file.sizeBytes} bytes | ${file.relativePath}`
    )
  ].join("\n");
}

async function materializeActionConnectorTurnAttachments(input: {
  request: ActionConnectorCodexRunnerInput["request"];
  prepared: ActionConnectorPreparedTurn;
}): Promise<MaterializedActionConnectorAttachment[]> {
  const attachmentIds = (input.request.attachments ?? []).map((item) => item.attachmentId);
  if (!attachmentIds.length) return [];
  return await actionConnectorAttachments.materialize({
    connectorId: input.prepared.connectorId,
    externalUserId: actionConnectorExternalUserKey(input.prepared.identity),
    conversationId: input.prepared.conversationId,
    attachmentIds,
    workspacePath: input.prepared.runtime.workspace
  });
}

type ActionConnectorActiveRun = {
  connectorId: string;
  externalUserId: string;
  controller: AbortController;
  session: SessionRecord;
};

const actionConnectorActiveRuns = new Map<string, ActionConnectorActiveRun>();

async function cancelActionConnectorRun(input: { connectorId: string; externalUserId: string; runId: string }): Promise<boolean> {
  const entry = actionConnectorActiveRuns.get(input.runId);
  if (!entry || entry.connectorId !== input.connectorId || entry.externalUserId !== input.externalUserId) return false;
  if (!entry.controller.signal.aborted) entry.controller.abort(new Error("action_connector_user_cancelled"));
  actionConnectorActiveRuns.delete(input.runId);
  await retireLiveRuntimeSession(entry.session, {
    status: "ended",
    reason: "action connector explicit cancel request",
    logLabel: "action connector chat"
  });
  return true;
}

async function resolveActionConnectorConversation(input: {
  connectorId: string;
  externalUserId: string;
  conversationId: string;
}): Promise<{ thread: ThreadRecord; externalConversationKey: string }> {
  const externalConversationKey = actionConnectorConversationKey({
    connectorId: input.connectorId,
    externalUserKey: input.externalUserId,
    conversationId: input.conversationId
  });
  const binding = await conversationRecords.getExternalConversationBinding(externalConversationKey);
  if (!binding || binding.integrationInstanceId !== input.connectorId) {
    throw new Error("Action connector conversation does not exist");
  }
  const thread = await conversationRecords.getThread(binding.threadId, binding.organizationId);
  if (!thread) throw new Error("Action connector thread does not exist");
  return { thread, externalConversationKey };
}

function actionConnectorMessageText(message: Record<string, unknown>): string {
  const content = Array.isArray(message.content) ? message.content : [];
  return content
    .map((part) => asRecord(part))
    .filter((part) => part?.type === "text" && typeof part.text === "string")
    .map((part) => String(part?.text ?? ""))
    .join("");
}

function actionConnectorMessageList(value: unknown, key: "attachments" | "artifacts"): Record<string, unknown>[] {
  const metadata = asRecord(asRecord(value)?.metadata);
  const items = metadata && Array.isArray(metadata[key]) ? metadata[key] : [];
  return items.map((item) => asRecord(item)).filter((item): item is Record<string, unknown> => Boolean(item));
}

async function getActionConnectorConversationMessages(input: {
  connectorId: string;
  externalUserId: string;
  conversationId: string;
}): Promise<Record<string, unknown>> {
  const { thread } = await resolveActionConnectorConversation(input);
  const repository = await conversationRecords.getMessageRepository(thread.id);
  const messages = repository.messages.flatMap((item) => {
    const message = asRecord(item.message);
    const role = message?.role === "user" || message?.role === "assistant" ? message.role : undefined;
    if (!message || !role) return [];
    return [{
      id: asString(message.id) || `${role}-${item.createdAt ?? thread.createdAt}`,
      role,
      text: actionConnectorMessageText(message),
      createdAt: asString(message.createdAt) || item.createdAt || thread.createdAt,
      status: role === "assistant" ? "completed" : undefined,
      attachments: actionConnectorMessageList(message, "attachments"),
      artifacts: actionConnectorMessageList(message, "artifacts")
    }];
  });
  return { conversationId: input.conversationId, messages };
}

async function sendActionConnectorArtifact(input: {
  connectorId: string;
  externalUserId: string;
  conversationId: string;
  artifactId: string;
  disposition: "inline" | "attachment";
  request: Request;
  response: Response;
}): Promise<void> {
  const { thread } = await resolveActionConnectorConversation(input);
  const currentUser: CurrentActor = {
    id: actionConnectorRuntimeOwnerId(input.connectorId),
    userType: "service",
    role: "integration",
    organizationId: trimOrUndefined(thread.organizationId) ?? "",
    organizationType: "integration",
    membershipType: "service"
  };
  await sendThreadArtifactContent({
    currentUser,
    threadId: thread.id,
    artifactId: input.artifactId,
    disposition: input.disposition,
    authorizedThread: thread,
    req: input.request,
    res: input.response
  });
}

function emitActionConnectorRuntimeEvent(
  emit: ActionConnectorCodexRunnerInput["emit"],
  projection: CodexRuntimeEventProjection
): void {
  for (const event of projectActionConnectorRuntimeEvents(projection)) {
    emit(event);
  }
}

async function resolveExistingConversationParentId(
  threadId: string,
  preferredParentId?: string | null
): Promise<string | null> {
  const repository = await conversationRecords.getMessageRepository(threadId);
  const preferred = trimOrUndefined(preferredParentId ?? undefined);
  if (preferred && repository.messages.some((item) => storedMessageId(item.message) === preferred)) return preferred;
  const repositoryHead = trimOrUndefined(repository.headId ?? undefined);
  if (repositoryHead && repository.messages.some((item) => storedMessageId(item.message) === repositoryHead)) {
    return repositoryHead;
  }
  for (const item of [...repository.messages].reverse()) {
    const messageId = storedMessageId(item.message);
    if (messageId) return messageId;
  }
  return null;
}

async function runActionConnectorCodexChat(input: ActionConnectorCodexRunnerInput): Promise<void> {
  input.signal?.throwIfAborted();
  const request = { ...input.request, conversationId: input.request.conversationId || randomUUID() };
  const runner = { ...input, request };
  const identity = actionConnectorIdentityFromRequest(runner);
  const key = actionConnectorConversationKey({
    connectorId: input.connector.id,
    externalUserKey: actionConnectorExternalUserKey(identity),
    conversationId: request.conversationId,
  });
  // Acquire before rewriting per-turn bridge files or resolving a session.
  // The database lease coordinates workers/processes and releases on a crash.
  return withCodexThreadRuntimeLease(`action-connector-conversation:${key}`, async () => {
    input.signal?.throwIfAborted();
    await runActionConnectorCodexChatUnlocked(runner);
  });
}

async function runActionConnectorCodexChatUnlocked(input: ActionConnectorCodexRunnerInput): Promise<void> {
  const prepared = await prepareActionConnectorRuntimeTurn(input);
  const archiveAfterDelivery = shouldArchiveLegacyProactiveConversation(input.request);
  const startedAt = Date.now();
  const acceptedAt = new Date(startedAt).toISOString();
  const explicitCancel = new AbortController();
  const mergedAbort = mergeAbortSignals([...(input.signal ? [input.signal] : []), explicitCancel.signal]);
  const attachments = await materializeActionConnectorTurnAttachments({ request: input.request, prepared });
  const activeRun: ActionConnectorActiveRun = {
    connectorId: input.connector.id,
    externalUserId: actionConnectorExternalUserKey(prepared.identity),
    controller: explicitCancel,
    session: prepared.session
  };
  actionConnectorActiveRuns.set(prepared.runId, activeRun);
  try {
  input.emit({
    type: "start",
    runId: prepared.runId,
    conversationId: prepared.conversationId
  });

  const externalUserId =
    trimOrUndefined(prepared.identity?.externalUserId) ??
    trimOrUndefined(prepared.identity?.externalUnionId);
  const externalUserName = trimOrUndefined(prepared.identity?.externalUserName);
  const turnMessageKey = actionConnectorTurnMessageKey(input.request, prepared.runId);
  const userMessageId = `${ACTION_CONNECTOR_CHANNEL}-user-${turnMessageKey}`;
  const actionConnectorParentId = await resolveExistingConversationParentId(
    prepared.thread.id,
    prepared.thread.headId
  );
  await conversationRecords.appendMessage({
    threadId: prepared.thread.id,
    parentId: actionConnectorParentId,
    message: actionConnectorStoredMessage("user", userMessageId, input.request.message, {
      integrationInstanceId: input.connector.id,
      externalConversationKey: prepared.externalConversationKey,
      conversationId: prepared.conversationId,
      runId: prepared.runId,
      context: input.request.context,
      attachments: attachments.map((file) => ({
        attachmentId: file.attachmentId,
        filename: file.filename,
        mimeType: file.mimeType,
        sizeBytes: file.sizeBytes,
        sha256: file.sha256
      })),
      externalUserId,
      externalUserName
    }),
    runConfig: {
      channel: ACTION_CONNECTOR_CHANNEL,
      integrationInstanceId: input.connector.id,
      externalConversationKey: prepared.externalConversationKey,
      runId: prepared.runId
    }
  });
  const actionConnectorClaim = await conversationRecords.claimTurnDelivery({
    threadId: prepared.thread.id,
    userMessageId,
    runId: prepared.runId,
    channel: ACTION_CONNECTOR_CHANNEL,
    acceptedAt
  });
  if (actionConnectorClaim.outcome === "superseded") {
    throw new Error("Action connector run was superseded before runtime execution");
  }

  await runCodexChannelTurn({
    channel: "openai_compatible_api",
    memoryChannel: ACTION_CONNECTOR_CHANNEL,
    currentUser: prepared.runtimeOwner,
    thread: prepared.thread,
    session: prepared.session,
    liveThread: prepared.liveThread,
    prompt: actionConnectorRuntimePrompt({ ...input, prepared, attachments }),
    memoryPrompt: input.request.message,
    memoryMetadata: {
      channel: ACTION_CONNECTOR_CHANNEL,
      integrationInstanceId: input.connector.id,
      externalConversationKey: prepared.externalConversationKey,
      conversationId: prepared.conversationId
    },
    usageSource: "action_connector_chat_stream",
    userCancelSignal: explicitCancel.signal,
    callerDisconnectSignal: input.callerDisconnectSignal,
    usageMetadata: {
      channel: ACTION_CONNECTOR_CHANNEL,
      integrationInstanceId: input.connector.id,
      externalConversationKey: prepared.externalConversationKey,
      conversationId: prepared.conversationId,
      runId: prepared.runId,
      externalUserId,
      externalUserName
    },
    signal: mergedAbort.signal,
    emptyAnswerText: input.request.locale.toLowerCase().startsWith("zh") ? "没有生成回答。" : "No answer was generated.",
    locale: input.request.locale,
    artifactScanStartedAt: new Date(startedAt - 2000),
    logLabel: "action connector chat",
    shouldSkipRetry: () => true,
    onUpstreamWait: input.onUpstreamWait,
    hasExternalContext: () => true,
    onEvent({ projection }) {
      emitActionConnectorRuntimeEvent(input.emit, projection);
    },
    onArtifacts({ artifacts: generatedArtifacts }) {
      input.emit({
        type: "artifact",
        files: generatedArtifacts.map((artifact) => ({
          artifactId: artifact.id,
          filename: artifact.displayName,
          mimeType: artifact.mimeType ?? null,
          sizeBytes: artifact.sizeBytes ?? null,
          previewStatus: artifact.previewStatus,
          downloadStatus: artifact.downloadStatus,
          blockedReason: artifact.blockedReason ?? null
        }))
      });
    },
    async onDone({ answerText, session: sessionForRun, generatedArtifacts, artifactContentPart, finalizedProcess }) {
      for (const event of actionConnectorCommentaryEntriesToEvents(finalizedProcess.liveCommentaryEntries)) {
        input.emit(event);
      }
      await conversationRecords.finalizeTurnDelivery({
        threadId: prepared.thread.id,
        userMessageId,
        runId: prepared.runId,
        channel: ACTION_CONNECTOR_CHANNEL,
        acceptedAt,
        status: "completed",
        assistant: {
          parentId: userMessageId,
          message: actionConnectorStoredMessage(
            "assistant",
            `${ACTION_CONNECTOR_CHANNEL}-assistant-${turnMessageKey}`,
            answerText,
            {
              integrationInstanceId: input.connector.id,
              externalConversationKey: prepared.externalConversationKey,
              conversationId: prepared.conversationId,
              runId: prepared.runId,
              sessionId: sessionForRun.sessionId,
              runtimeOwnerId: prepared.runtimeOwner.id,
              artifacts: generatedArtifacts.map((artifact) => ({
                artifactId: artifact.id,
                filename: artifact.displayName,
                mimeType: artifact.mimeType ?? null,
                sizeBytes: artifact.sizeBytes ?? null,
                previewStatus: artifact.previewStatus,
                downloadStatus: artifact.downloadStatus,
                blockedReason: artifact.blockedReason ?? null
              }))
            },
            artifactContentPart ? [...finalizedProcess.contentParts, artifactContentPart] : finalizedProcess.contentParts
          ),
          runConfig: {
            channel: ACTION_CONNECTOR_CHANNEL,
            integrationInstanceId: input.connector.id,
            externalConversationKey: prepared.externalConversationKey,
            runId: prepared.runId,
            sessionId: sessionForRun.sessionId
          }
        }
      });
      await conversationRecords.touchExternalConversation({
        externalConversationKey: prepared.externalConversationKey,
        lastExternalMessageId: prepared.runId,
        lastMessageAt: new Date(),
        metadata: {
          integrationSlug: trimOrUndefined(input.connector.slug ?? undefined),
          lastRunId: prepared.runId,
          lastSessionId: sessionForRun.sessionId,
          runtimeOwnerId: prepared.runtimeOwner.id,
          externalIdentity: prepared.identity ?? null
        }
      });
      input.emit({ type: "done", durationMs: Date.now() - startedAt });
    },
    onTelemetryError(error) {
      console.warn("action connector chat usage telemetry failed", {
        connectorId: input.connector.id,
        conversationId: prepared.conversationId,
        detail: error instanceof Error ? error.message : String(error)
      });
    }
  });
  } finally {
    const current = actionConnectorActiveRuns.get(prepared.runId);
    if (current === activeRun) actionConnectorActiveRuns.delete(prepared.runId);
    mergedAbort.dispose();
    prepared.disposeBridge?.();
    if (archiveAfterDelivery) {
      try {
        await conversationRecords.updateThread(prepared.thread.id, { status: "archived" });
      } catch (error) {
        console.warn("action connector failed to archive legacy proactive thread", {
          threadId: prepared.thread.id,
          runId: prepared.runId,
          detail: error instanceof Error ? error.message : String(error)
        });
      }
    }
  }
}

async function handleCrestChatStream(req: Request, res: Response): Promise<void> {
  initSSE(res);
  const heartbeat = setInterval(() => sendSSE(res, "ping", { now: new Date().toISOString() }), 15000);
  const streamAbort = createSseAbortLifecycle(req, res);
  const explicitCancel = new AbortController();
  const runAbort = mergeAbortSignals([explicitCancel.signal]);
  let unregisterRun: (() => void) | undefined;
  let crestInput: z.infer<typeof crestChatStreamSchema> | undefined;
  let crestThreadId: string | undefined;
  let crestUserMessageId: string | undefined;
  let crestCurrentActor: CurrentActor | undefined;
  let crestAssistantMessageWritten = false;
  let crestRuntimeSession: SessionRecord | undefined;
  let crestRuntimeFailure: string | undefined;
  let crestDeliveryRunId: string | undefined;
  let crestDeliveryAcceptedAt: string | undefined;
  try {
    const input = crestChatStreamSchema.parse(req.body || {});
    crestInput = input;
    const deliveryRunId = trimOrUndefined(input.clientRunId) ?? randomUUID();
    crestDeliveryRunId = deliveryRunId;
    crestDeliveryAcceptedAt = new Date().toISOString();
    const drainReason = await getDeploymentDrainReason();
    if (drainReason) {
      sendSSE(res, "error", { message: drainReason });
      return;
    }

    const currentUser = await resolveCrestActor(input);
    crestCurrentActor = currentUser;
    unregisterRun = registerCrestActiveChatRun({
      clientRunId: input.clientRunId,
      userId: currentUser.id,
      controller: explicitCancel
    });
    const { thread, session } = await ensureCrestChatThread({
      currentUser,
      conversationId: input.conversationId,
      message: input.message,
      context: input.context
    });
    crestThreadId = thread.id;
    let currentSession = session;
    crestRuntimeSession = currentSession;
    attachCrestActiveChatRunSession({
      clientRunId: input.clientRunId,
      userId: currentUser.id,
      session: currentSession
    });
    let liveThread = liveRuntimeThreads.get(currentSession.sessionId) || await restoreLiveRuntimeThread(currentSession);
    if (!liveThread) {
      const resumeCodexThreadId = await latestCodexThreadIdForAgentThread(thread.id);
      currentSession = await ensureThreadSession(currentUser, thread.id, {
        codex_run_config: thread.codexRunConfig,
        force_run_profile_controls: true,
        resume_codex_thread_id: resumeCodexThreadId
      });
      crestRuntimeSession = currentSession;
      attachCrestActiveChatRunSession({
        clientRunId: input.clientRunId,
        userId: currentUser.id,
        session: currentSession
      });
      liveThread = liveRuntimeThreads.get(currentSession.sessionId) || await restoreLiveRuntimeThread(currentSession);
    }
    if (!liveThread) throw new Error("Agent Studio session is not available");

    await assertChatAllowsNewSession({
      currentUser,
      model: currentSession.model,
      threadId: thread.id,
      sessionId: currentSession.sessionId,
      featureType: "chat"
    });

    const preparedAttachments = await materializeCrestAttachments({
      input,
      workspacePath: currentSession.workspace,
      threadId: thread.id
    });

    const parentForUserMessage = await closeDanglingCrestUserHead({
      threadId: thread.id,
      headId: thread.headId ?? null,
      conversationId: input.conversationId,
      context: input.context ?? {}
    });

    const userMessageId = `crest-user-${randomUUID().replace(/-/g, "")}`;
    crestUserMessageId = userMessageId;
    await conversationRecords.appendMessage({
      threadId: thread.id,
      parentId: parentForUserMessage,
      message: crestStoredMessage(
        "user",
        userMessageId,
        input.message,
        {
          conversationId: input.conversationId,
          context: input.context ?? {}
        },
        preparedAttachments
      ),
      runConfig: { channel: "crest", conversationId: input.conversationId }
    });
    const crestClaim = await conversationRecords.claimTurnDelivery({
      threadId: thread.id,
      userMessageId,
      runId: deliveryRunId,
      channel: "crest",
      acceptedAt: crestDeliveryAcceptedAt
    });
    if (crestClaim.outcome === "superseded") {
      throw new Error("Crest chat run was superseded before runtime execution");
    }

    const turnResult = await runCodexChannelTurn({
      channel: "crest",
      memoryChannel: "crest",
      currentUser,
      thread,
      session: currentSession,
      liveThread,
      prompt: crestRuntimePrompt(input, preparedAttachments),
      memoryPrompt: input.message,
      memoryMetadata: {
        conversationId: input.conversationId
      },
      usageSource: "crest_chat_stream",
      userCancelSignal: explicitCancel.signal,
      signal: runAbort.signal,
      emptyAnswerText: "(无输出)",
      locale: "zh",
      artifactScanStartedAt: new Date(Date.now() - 2000),
      logLabel: "crest chat",
      shouldSkipRetry: () => explicitCancel.signal.aborted,
      hasExternalContext: (sessionForRun) =>
        preparedAttachments.length > 0 || codexRunConfigHasExternalContext(sessionForRun.codexRunConfig),
      onEvent({ projection }) {
        emitCrestRuntimeEvent(res, projection, { emitReasoningThought: false });
        emitCrestCommentaryThoughts(res, projection.liveCommentaryEntries);
      },
      onArtifacts({ session: sessionForRun, artifacts }) {
        sendSSE(res, "artifacts", {
          threadId: thread.id,
          sessionId: sessionForRun.sessionId,
          artifacts: artifacts.map(artifactOut)
        });
      },
      onArtifactError() {
        sendSSE(res, "artifact_warning", {
          detail: "Generated files could not be registered for Crest download"
        });
      },
      async onDone({ answerText, session: sessionForRun, generatedArtifacts, artifactContentPart, finalizedProcess }) {
        if (explicitCancel.signal.aborted) return;
        emitCrestCommentaryThoughts(res, finalizedProcess.liveCommentaryEntries);
        const processContentParts = finalizedProcess.contentParts;
        await conversationRecords.finalizeTurnDelivery({
          threadId: thread.id,
          userMessageId,
          runId: deliveryRunId,
          channel: "crest",
          acceptedAt: crestDeliveryAcceptedAt,
          status: "completed",
          assistant: {
            parentId: userMessageId,
            message: crestStoredMessage(
              "assistant",
              `crest-assistant-${createHash("sha256").update(deliveryRunId).digest("hex").slice(0, 24)}`,
              answerText,
              {
                conversationId: input.conversationId,
                sessionId: sessionForRun.sessionId,
                artifacts: generatedArtifacts.map(artifactOut)
              },
              [],
              artifactContentPart ? [...processContentParts, artifactContentPart] : processContentParts
            ),
            runConfig: {
              channel: "crest",
              conversationId: input.conversationId,
              runId: deliveryRunId,
              sessionId: sessionForRun.sessionId
            }
          }
        });
        crestAssistantMessageWritten = true;
        streamAbort.markSettled();
        sendSSE(res, "done", {
          output: answerText,
          durationMs: 0,
          threadId: thread.id,
          sessionId: sessionForRun.sessionId
        });
      },
      onRetry() {
        sendSSE(res, "thought", {
          text: "检测到底层运行时会话已过期，正在重建运行环境并重试本轮请求。"
        });
      },
      onUpstreamRetry({ attempt, maxAttempts, delayMs }) {
        sendSSE(res, "thought", {
          text: `模型服务繁忙，${Math.round(delayMs / 1000)} 秒后自动重试（第 ${attempt}/${maxAttempts} 次）。`
        });
      },
      onTelemetryError(error) {
        console.warn("crest chat usage telemetry failed", {
          threadId: thread.id,
          detail: error instanceof Error ? error.message : String(error)
        });
      }
    });
    crestRuntimeSession = turnResult.session;

  } catch (error) {
    if (crestRuntimeSession && !explicitCancel.signal.aborted) {
      crestRuntimeFailure = error instanceof Error ? error.message : String(error);
    }
    const runtimeError = presentCodexRuntimeError(error, req.header("accept-language"));
    const errorSent =
      !streamAbort.disconnected &&
      !explicitCancel.signal.aborted &&
      !res.writableEnded &&
      sendSSE(
        res,
        "error",
        runtimeError ?? { message: error instanceof Error ? error.message : "Crest chat stream failed" }
      );
    if (errorSent && crestRuntimeFailure) {
      reportVisibleConversationFailure({
        source: "crest_chat_stream",
        channel: "crest",
        organizationId: crestCurrentActor?.organizationId,
        userId: crestCurrentActor?.id,
        threadId: crestThreadId,
        sessionId: crestRuntimeSession?.sessionId,
        userMessageId: crestUserMessageId,
        externalConversationId: crestInput?.conversationId,
        audience: recoveryAudienceForActor(crestCurrentActor),
        severity: "high",
        reasonCode: "runtime_error",
        title: "CREST 回答失败",
        questionPreview: crestInput?.message,
        failureDetail: crestRuntimeFailure,
        metadata: {
          clientRunId: crestInput?.clientRunId,
          conversationId: crestInput?.conversationId,
          assistantMessageWritten: crestAssistantMessageWritten
        }
      });
    }
  } finally {
    if (
      explicitCancel.signal.aborted &&
      crestThreadId &&
      crestUserMessageId &&
      !crestAssistantMessageWritten &&
      crestInput &&
      crestDeliveryRunId
    ) {
      await appendCrestStoppedAssistant({
        threadId: crestThreadId,
        parentId: crestUserMessageId,
        conversationId: crestInput.conversationId,
        context: crestInput.context ?? {},
        reason: "explicit_cancel",
        runId: crestDeliveryRunId,
        acceptedAt: crestDeliveryAcceptedAt
      }).catch((error) => {
        console.warn("crest chat failed to append stopped assistant", {
          threadId: crestThreadId,
          userMessageId: crestUserMessageId,
          detail: error instanceof Error ? error.message : String(error)
        });
      });
    }
    if (explicitCancel.signal.aborted) {
      await retireLiveRuntimeSession(crestRuntimeSession, {
        status: "ended",
        reason: "crest explicit cancel",
        logLabel: "crest chat"
      });
    } else if (crestRuntimeFailure) {
      await retireLiveRuntimeSession(crestRuntimeSession, {
        status: "failed",
        reason: `crest runtime failure: ${crestRuntimeFailure}`,
        logLabel: "crest chat"
      });
    }
    unregisterRun?.();
    runAbort.dispose();
    streamAbort.markSettled();
    streamAbort.dispose();
    clearInterval(heartbeat);
    if (!res.writableEnded) res.end();
  }
}

async function handleCrestChatCancel(req: Request, res: Response): Promise<void> {
  try {
    const input = crestChatCancelSchema.parse(req.body || {});
    const currentUser = await resolveCrestActor(input);
    const cancelled = await cancelCrestActiveChatRun(input.clientRunId, currentUser.id);
    res.json({ cancelled });
  } catch (error) {
    res.status(400).json({
      detail: error instanceof Error ? error.message : "Crest chat cancel failed"
    });
  }
}

async function handleCrestArtifactContent(req: Request, res: Response): Promise<void> {
  try {
    const input = crestArtifactContentSchema.parse(req.body || {});
    const currentUser = await resolveCrestActor(input);
    await sendThreadArtifactContent({
      currentUser,
      threadId: input.threadId,
      artifactId: input.artifactId,
      disposition: input.disposition ?? "attachment",
      req,
      res
    });
  } catch (error) {
    if (!res.headersSent) {
      res.status(400).json({
        detail: error instanceof Error ? error.message : "Crest artifact download failed"
      });
    }
  }
}

function crestThreadTitle(message: string): string {
  const normalized = message.replace(/\s+/g, " ").trim();
  return normalized ? `Crest CRM - ${normalized.slice(0, 40)}` : "Crest CRM 对话";
}

async function closeDanglingCrestUserHead(input: {
  threadId: string;
  headId?: string | null;
  conversationId: string;
  context: Record<string, unknown>;
}): Promise<string | null> {
  const headId = trimOrUndefined(input.headId ?? undefined);
  try {
    const repository = await conversationRecords.getMessageRepository(input.threadId);
    const resolvedHeadId = await resolveExistingConversationParentId(input.threadId, headId);
    if (!resolvedHeadId) return null;
    const headMessage = repository.messages.find((item) => storedMessageId(item.message) === resolvedHeadId);
    if (!headMessage || storedMessageRole(headMessage.message) !== "user") return resolvedHeadId;
    const message = asRecord(headMessage.message);
    const metadata = asRecord(message?.metadata);
    if (metadata?.channel !== "crest") return resolvedHeadId;
    const stoppedId = await appendCrestStoppedAssistant({
      threadId: input.threadId,
      parentId: resolvedHeadId,
      conversationId: input.conversationId,
      context: input.context,
      reason: "dangling_user_head",
      runId: storedPortalRunId(headMessage.message, headMessage.runConfig)
    });
    return stoppedId;
  } catch (error) {
    console.warn("crest chat failed to close dangling user head", {
      threadId: input.threadId,
      headId,
      detail: error instanceof Error ? error.message : String(error)
    });
    return await resolveExistingConversationParentId(input.threadId, headId).catch(() => null);
  }
}

async function appendCrestStoppedAssistant(input: {
  threadId: string;
  parentId: string;
  conversationId: string;
  context: Record<string, unknown>;
  reason: "explicit_cancel" | "dangling_user_head";
  runId?: string;
  acceptedAt?: string;
}): Promise<string> {
  const runId = trimOrUndefined(input.runId) ?? `crest-stopped-${randomUUID()}`;
  const assistantId = `crest-assistant-stopped-${createHash("sha256").update(runId).digest("hex").slice(0, 24)}`;
  await conversationRecords.finalizeTurnDelivery({
    threadId: input.threadId,
    userMessageId: input.parentId,
    runId,
    channel: "crest",
    acceptedAt: input.acceptedAt,
    status: "stopped",
    assistant: {
      parentId: input.parentId,
      message: crestStoredMessage("assistant", assistantId, "已停止回答。", {
        conversationId: input.conversationId,
        context: input.context,
        stopped: true,
        stopReason: input.reason
      }),
      runConfig: { channel: "crest", conversationId: input.conversationId, runId }
    }
  });
  return assistantId;
}

function crestStoredMessage(
  role: "user" | "assistant",
  id: string,
  text: string,
  metadata: Record<string, unknown>,
  attachments: PreparedCrestAttachment[] = [],
  contentParts: Record<string, unknown>[] = []
) {
  const stopped = role === "assistant" && metadata.stopped === true;
  const storedAttachments = attachments.map((attachment) => ({
    type: crestAttachmentKind(attachment.mimeType),
    name: attachment.name,
    contentType: attachment.mimeType,
    content: [
      {
        type: "text",
        text: uploadedFileHint({
          name: attachment.name,
          path: attachment.path,
          relativePath: attachment.relativePath,
          mimeType: attachment.mimeType,
          bytes: attachment.bytes
        })
      }
    ]
  }));
  return {
    id,
    role,
    content: [{ type: "text", text }, ...contentParts],
    ...(storedAttachments.length > 0 ? { attachments: storedAttachments } : {}),
    createdAt: new Date().toISOString(),
    ...(role === "assistant"
      ? { status: stopped ? { type: "incomplete", reason: "cancelled" } : { type: "completed" } }
      : {}),
    metadata: {
      channel: "crest",
      ...metadata
    }
  };
}

type PreparedCrestAttachment = {
  id: string;
  name: string;
  mimeType: string;
  bytes: number;
  sha256?: string;
  path: string;
  relativePath: string;
};

async function materializeCrestAttachments(input: {
  input: z.infer<typeof crestChatStreamSchema>;
  workspacePath: string;
  threadId: string;
}): Promise<PreparedCrestAttachment[]> {
  const attachments = input.input.attachments ?? [];
  if (attachments.length === 0) return [];
  const config = await assertCrestClient(input.input);
  const uploadDir = getThreadWorkspaceUploadDir(input.workspacePath, input.threadId);
  await fs.mkdir(uploadDir, { recursive: true });

  const out: PreparedCrestAttachment[] = [];
  let index = 0;
  for (const attachment of attachments) {
    index += 1;
    const downloaded = await downloadCrestAttachment({
      config,
      delegationToken: input.input.delegationToken,
      fileId: attachment.fileId
    });
    const safeName = sanitizeUploadFilename(attachment.name);
    const storedName = `${Date.now()}-${String(index).padStart(2, "0")}-${safeName}`;
    const absolutePath = path.join(uploadDir, storedName);
    await fs.writeFile(absolutePath, downloaded.content);
    out.push({
      id: attachment.fileId,
      name: safeName,
      mimeType: downloaded.mimeType || attachment.mimeType || "application/octet-stream",
      bytes: downloaded.content.length,
      sha256: downloaded.sha256 || attachment.sha256,
      path: absolutePath,
      relativePath: normalizeRelativePath(path.relative(uploadDir, absolutePath))
    });
  }
  return out;
}

async function downloadCrestAttachment(input: {
  config: { baseUrl: string; clientId: string; clientSecret: string };
  delegationToken: string;
  fileId: string;
}): Promise<{ content: Buffer; mimeType: string; sha256?: string }> {
  const response = await fetch(
    `${input.config.baseUrl.replace(/\/+$/, "")}/v1/agent-studio/files/download`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        clientId: input.config.clientId,
        clientSecret: input.config.clientSecret,
        delegationToken: input.delegationToken,
        fileId: input.fileId
      })
    }
  );
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(detail || `Crest attachment download failed: HTTP ${response.status}`);
  }
  const content = Buffer.from(await response.arrayBuffer());
  return {
    content,
    mimeType: response.headers.get("content-type") || "application/octet-stream",
    sha256: trimOrUndefined(response.headers.get("x-crest-agent-file-sha256") ?? undefined)
  };
}

function crestAttachmentKind(contentType?: string): "image" | "document" | "file" {
  const normalized = trimOrUndefined(contentType)?.toLowerCase() ?? "";
  if (normalized.startsWith("image/")) return "image";
  if (
    normalized === "application/pdf" ||
    normalized.includes("word") ||
    normalized.includes("excel") ||
    normalized.startsWith("text/")
  ) {
    return "document";
  }
  return "file";
}

function crestRuntimePrompt(
  input: z.infer<typeof crestChatStreamSchema>,
  attachments: PreparedCrestAttachment[] = []
): string {
  const context = input.context ?? {};
  const route = typeof context.route === "string" && context.route.trim() ? context.route.trim() : "";
  const attachmentLines = attachments.map((attachment) =>
    uploadedFileHint({
      name: attachment.name,
      path: attachment.path,
      relativePath: attachment.relativePath,
      mimeType: attachment.mimeType,
      bytes: attachment.bytes
    })
  );
  return [
    "这条消息来自 Crest CRM 内嵌 Agent 助手。",
    "你已经通过 crest_crm MCP 获得当前 Crest 用户的委托访问能力。",
    "需要查询或操作 CRM 数据时，优先使用 crest_crm 工具；不要要求用户手动复制系统数据。",
    route ? `当前 Crest 页面：${route}` : undefined,
    attachmentLines.length > 0
      ? "用户本轮上传了以下原文件附件。请直接读取这些工作区文件，保留文件内格式、表格、样式和模板结构："
      : undefined,
    ...attachmentLines,
    "",
    "用户问题：",
    input.message
  ]
    .filter((line) => line !== undefined)
    .join("\n");
}

function emitCrestRuntimeEvent(
  res: Response,
  projection: CodexRuntimeEventProjection,
  options: { emitReasoningThought?: boolean } = {}
): void {
  if (projection.answerDelta) {
    sendSSE(res, "delta", { text: projection.answerDelta });
    return;
  }
  if (projection.commentaryDelta) {
    sendSSE(res, "thought", projection.commentaryDelta);
    return;
  }
  if (projection.reasoningText && options.emitReasoningThought !== false) {
    sendSSE(res, "thought", { text: truncateText(projection.reasoningText, 1200) });
    return;
  }
  if (projection.toolCall) {
    sendSSE(res, "tool_call", { name: projection.toolCall.name, args: projection.toolCall.args });
    const actionPayload = parseCrestActionPayload(projection.toolCall.result);
    if (actionPayload?.requiresConfirmation === true) {
      sendSSE(res, "action_preview", { name: projection.toolCall.name, preview: actionPayload });
    } else {
      sendSSE(res, "tool_result", {
        name: projection.toolCall.name,
        output: stringifyToolResult(projection.toolCall.result)
      });
    }
    const uiIntent = asRecord(actionPayload?.uiIntent);
    if (uiIntent) sendSSE(res, "ui_intent", uiIntent);
  }
}

function emitCrestCommentaryThoughts(res: Response, entries: CodexCommentaryEntry[] | undefined): void {
  for (const entry of entries ?? []) {
    const payload = crestCommentaryEntryToThoughtPayload(entry);
    if (payload) sendSSE(res, "thought", payload);
  }
}

function truncateText(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max)}...` : value;
}

function parseCrestActionPayload(result: unknown): Record<string, unknown> | null {
  const direct = asRecord(result);
  const content = Array.isArray(direct?.content) ? direct.content : undefined;
  const text =
    content
      ?.map((item) => asRecord(item)?.text)
      .find((value): value is string => typeof value === "string" && value.trim().startsWith("{")) ??
    undefined;
  if (!text) return direct;
  try {
    const parsed = JSON.parse(text) as unknown;
    const payload = asRecord(parsed);
    if (payload && isCrestActionEnvelope(payload)) return payload;
    return asRecord(payload?.result) ?? payload;
  } catch {
    return direct;
  }
}

function isCrestActionEnvelope(payload: Record<string, unknown>): boolean {
  return (
    typeof payload.actionId === "string" ||
    typeof payload.requiresConfirmation === "boolean" ||
    typeof payload.confirmationToken === "string" ||
    Boolean(asRecord(payload.uiIntent))
  );
}

function stringifyToolResult(result: unknown): string {
  const payload = parseCrestActionPayload(result);
  if (payload) return JSON.stringify(payload, null, 2);
  if (typeof result === "string") return result;
  return JSON.stringify(result ?? null, null, 2);
}

async function listDepartmentIdsForActor(actor: CurrentActor): Promise<string[]> {
  if (!isInternalOrganizationType(actor.organizationType)) {
    return [];
  }
  return listDepartmentSubjectIdsForUser(actor.id);
}

async function portalSecurityDomainIdForActor(actor: CurrentActor): Promise<string | undefined> {
  return (await securityDomains.getForUser({
    organizationId: actor.organizationId,
    userId: actor.id
  }))?.id;
}

async function getPortalOwnedThread(threadId: string, actor: CurrentActor): Promise<ThreadRecord | undefined> {
  const [thread, securityDomainId] = await Promise.all([
    threads.getOwned(threadId, actor.id, actor.organizationId),
    portalSecurityDomainIdForActor(actor)
  ]);
  if (!thread) return undefined;
  return trimOrUndefined(thread.securityDomainId) === trimOrUndefined(securityDomainId) ? thread : undefined;
}

async function getPortalReadableThread(threadId: string, actor: CurrentActor): Promise<ThreadRecord | undefined> {
  const owned = await getPortalOwnedThread(threadId, actor);
  if (owned) return owned;
  if (!isInternalPortalActor(actor)) return undefined;
  return trainingCatalog.getThread({
    viewer: {
      userId: actor.id,
      organizationId: actor.organizationId,
      organizationType: actor.organizationType || ""
    },
    threadId
  });
}

function roleIdsForActor(actor: CurrentActor): string[] {
  return resolveResourceRoleIds({
    platformRole: actor.role,
    organizationType: actor.organizationType,
    membershipType: actor.membershipType
  });
}

async function resolveModeSelection(input: {
  currentUser: CurrentActor;
  modeHint?: string;
}): Promise<ModeSelection> {
  const roleIds = roleIdsForActor(input.currentUser);
  const departmentIds = await listDepartmentIdsForActor(input.currentUser);
  const runtimeOptions = await portalRuntimeOptions.resolve({
    organizationId: input.currentUser.organizationId,
    userId: input.currentUser.id,
    roleIds,
    departmentIds,
    membershipType: input.currentUser.membershipType,
    audience: isExternalActor(input.currentUser) ? "external" : "internal"
  });
  if (!runtimeOptions.modes.length) {
    throw new Error("No available agent mode for the current account");
  }

  const requestedModeId = trimOrUndefined(input.modeHint);
  const selectedMode =
    runtimeOptions.modes.find((mode) => mode.id === requestedModeId) ||
    runtimeOptions.modes.find((mode) => mode.id === runtimeOptions.defaults.mode) ||
    runtimeOptions.modes[0];
  if (!selectedMode) {
    throw new Error("No available agent mode for the current account");
  }

  return {
    modeId: selectedMode.id,
    workspaceRootPath: await resolveEffectiveSessionWorkspaceRootPath(),
    runtimeProfile: selectedMode.runtimeProfile
  };
}

async function resolveEnabledSkillsForMode(input: {
  currentUser: CurrentActor;
  modeId: string;
  codexRunConfig?: Record<string, unknown>;
}): Promise<EnabledSkillSelection[]> {
  const requested = enabledSkillSelectionsFromRunConfig(input.codexRunConfig);
  return resolveSelectedSkillIdsForMode({
    currentUser: input.currentUser,
    modeId: input.modeId,
    skillIds: requested.map((skill) => skill.id)
  });
}

async function resolveSelectedSkillIdsForMode(input: {
  currentUser: CurrentActor;
  modeId: string;
  skillIds: string[];
}): Promise<EnabledSkillSelection[]> {
  const requestedIds = Array.from(new Set(input.skillIds.map((skillId) => skillId.trim()).filter(Boolean)));
  if (requestedIds.length === 0) return [];

  const runtimeOptions = await portalRuntimeOptions.resolve({
    organizationId: input.currentUser.organizationId,
    userId: input.currentUser.id,
    roleIds: roleIdsForActor(input.currentUser),
    departmentIds: await listDepartmentIdsForActor(input.currentUser),
    membershipType: input.currentUser.membershipType,
    audience: isExternalActor(input.currentUser) ? "external" : "internal"
  });
  const selectedMode = runtimeOptions.modes.find((mode) => mode.id === input.modeId);
  const availableById = new Map((selectedMode?.availableSkills ?? []).map((skill) => [skill.id, skill] as const));
  const denied = requestedIds.filter((skillId) => !availableById.has(skillId));
  if (denied.length > 0) {
    throw new Error(`Selected skill is not available for this agent mode: ${denied.join(", ")}`);
  }
  return requestedIds.map((skillId) => {
    const availableSkill = availableById.get(skillId)!;
    return {
      id: availableSkill.id,
      name: availableSkill.name,
      managedSkillId: trimOrUndefined(availableSkill.managedSkillId),
      sourcePath: trimOrUndefined(availableSkill.sourcePath),
      activationPrompt: trimOrUndefined(availableSkill.activationPrompt)
    };
  });
}

async function materializeCodexHomeForRunConfig(input: {
  scopeId?: string;
  scopeSegments?: string[];
  codexRunConfig?: Record<string, unknown>;
  additionalSkills?: Array<{ name: string; sourcePath?: string }>;
}): Promise<{ codexHome: string; codexRunConfig?: Record<string, unknown> }> {
  const enabledSkills = enabledSkillSelectionsFromRunConfig(input.codexRunConfig);
  const materializedSkills = new Map<string, { name: string; sourcePath?: string }>();
  for (const skill of enabledSkills) {
    materializedSkills.set(skill.name, { name: skill.name, sourcePath: skill.sourcePath });
  }
  for (const skill of input.additionalSkills ?? []) {
    if (!materializedSkills.has(skill.name)) materializedSkills.set(skill.name, skill);
  }
  const codexHome = await nativeCodexSkills.materializeSessionHome({
    scopeId: input.scopeId,
    scopeSegments: input.scopeSegments,
    enabledSkills: [...materializedSkills.values()]
  });
  await syncAgentStudioMemoryProjection(codexHome);
  return {
    codexHome,
    codexRunConfig: withRunConfigCodexHome(input.codexRunConfig, codexHome)
  };
}

async function resolveRuntimeHomeSkills(input: {
  codexRunConfig?: Record<string, unknown>;
  userId?: string | null;
  additionalSkills?: Array<{ name: string; sourcePath?: string }>;
}): Promise<MaterializedCodexSkillInput[]> {
  // Portal presentation (localized labels, summaries, icons, examples and card
  // styling) lives in SkillCatalog and must never participate in this runtime
  // fingerprint. Only executable Skill identity and source paths belong here.
  const materializedSkills = new Map<string, MaterializedCodexSkillInput>();
  for (const skill of enabledSkillSelectionsFromRunConfig(input.codexRunConfig)) {
    materializedSkills.set(skill.name, { name: skill.name, sourcePath: skill.sourcePath });
  }
  const userId = trimOrUndefined(input.userId ?? undefined);
  const automaticSkills = [
    ...(input.additionalSkills ?? []),
    ...(userId
      ? await resolveAutomaticRuntimeSkillsForUser(userId)
      : [])
  ];
  for (const skill of automaticSkills) {
    if (!materializedSkills.has(skill.name)) {
      materializedSkills.set(skill.name, skill);
    }
  }
  return [...materializedSkills.values()].sort((left, right) => left.name.localeCompare(right.name));
}

async function reconcileRuntimeHomeCapabilities(input: {
  codexHome: string;
  codexRunConfig?: Record<string, unknown>;
  userId?: string | null;
  additionalSkills?: Array<{ name: string; sourcePath?: string }>;
}): Promise<CodexHomeCapabilityReconciliation> {
  return await nativeCodexSkills.reconcileSessionHomeCapabilities({
    sessionHome: input.codexHome,
    enabledSkills: await resolveRuntimeHomeSkills(input)
  });
}

async function materializeSharedCodexHomeForRunConfig(input: {
  currentUser: CurrentActor;
  modeId: string;
  codexRunConfig?: Record<string, unknown>;
}): Promise<{ codexHome: string; codexRunConfig?: Record<string, unknown> }> {
  const scope = buildSharedCodexHomeScope({
    actor: {
      organizationId: input.currentUser.organizationId,
      organizationSlug: input.currentUser.organizationSlug,
      userId: input.currentUser.id
    },
    modeId: input.modeId,
    codexRunConfig: input.codexRunConfig
  });
  return materializeCodexHomeForRunConfig({
    scopeSegments: scope.scopeSegments,
    codexRunConfig: input.codexRunConfig,
    additionalSkills: await resolveAutomaticRuntimeSkillsForUser(input.currentUser.id)
  });
}

async function materializeSharedIntegrationCodexHomeForRunConfig(input: {
  provider: string;
  integrationInstanceId: string;
  modeId: string;
  capabilityProfile?: string;
  codexRunConfig?: Record<string, unknown>;
}): Promise<{ codexHome: string; codexRunConfig?: Record<string, unknown> }> {
  const scope = buildSharedIntegrationCodexHomeScope({
    provider: input.provider,
    integrationInstanceId: input.integrationInstanceId,
    modeId: input.modeId,
    capabilityProfile: input.capabilityProfile,
    codexRunConfig: input.codexRunConfig
  });
  return materializeCodexHomeForRunConfig({
    scopeSegments: scope.scopeSegments,
    codexRunConfig: input.codexRunConfig
  });
}

async function allocateUserAgentWorkspacePath(input: {
  currentUser: CurrentActor;
  modeHint?: string;
  securityDomainId?: string;
  threadId?: string;
}): Promise<ModeSelection & { workspacePath: string }> {
  const selection = await resolveModeSelection({
    currentUser: input.currentUser,
    modeHint: input.modeHint
  });
  const baseWorkspacePath = buildUserAgentWorkspacePath({
    rootPath: selection.workspaceRootPath,
    actor: {
      organizationId: input.currentUser.organizationId,
      organizationSlug: input.currentUser.organizationSlug,
      userId: input.currentUser.id
    },
    modeId: selection.modeId,
    securityDomainId: input.securityDomainId
  });
  const workspacePath = input.threadId
    ? path.join(baseWorkspacePath, `thread-${sanitizePathSegment(input.threadId, "thread")}`)
    : baseWorkspacePath;
  await fs.mkdir(workspacePath, { recursive: true });
  return {
    ...selection,
    workspacePath
  };
}

function userAgentWorkspacePathForSelection(input: {
  currentUser: CurrentActor;
  selection: ModeSelection;
  securityDomainId?: string;
  threadId?: string;
}): string {
  const baseWorkspacePath = buildUserAgentWorkspacePath({
    rootPath: input.selection.workspaceRootPath,
    actor: {
      organizationId: input.currentUser.organizationId,
      organizationSlug: input.currentUser.organizationSlug,
      userId: input.currentUser.id
    },
    modeId: input.selection.modeId,
    securityDomainId: input.securityDomainId
  });
  return input.threadId
    ? path.join(baseWorkspacePath, `thread-${sanitizePathSegment(input.threadId, "thread")}`)
    : baseWorkspacePath;
}

async function materializeUserAgentCodexHomeForRunConfig(input: {
  currentUser: CurrentActor;
  modeId: string;
  codexRunConfig?: Record<string, unknown>;
}): Promise<{ codexHome: string; codexRunConfig?: Record<string, unknown> }> {
  return materializeSharedCodexHomeForRunConfig({
    currentUser: input.currentUser,
    modeId: input.modeId,
    codexRunConfig: input.codexRunConfig
  });
}

// Called when a conversation turn is about to use the thread workspace.
async function prepareThreadWorkspaceForTurn(workspace: string): Promise<void> {
  await restoreThreadOffloadedFiles(workspace);
  await markThreadWorkspaceActive(workspace).catch((error) => {
    console.warn("failed to mark thread workspace active", {
      workspace,
      error: error instanceof Error ? error.message : String(error)
    });
  });
}

// Idle threads may have had uploads and deliverables offloaded (see thread-file-offload.ts);
// put them back before anything reads the thread workspace. Never blocks the caller on failure.
async function restoreThreadOffloadedFiles(workspacePath: string | undefined): Promise<void> {
  const workspace = trimOrUndefined(workspacePath);
  if (!workspace) return;
  try {
    const result = await restoreOffloadedThreadFiles(workspace, appConfig.threadOffloadRoot);
    if (result.restored || result.missingObjects) {
      console.info("restored offloaded thread files", { workspace, ...result });
    }
  } catch (error) {
    console.warn("failed to restore offloaded thread files", {
      workspace,
      error: error instanceof Error ? error.message : String(error)
    });
  }
}

function getThreadUploadTempDir(threadId: string): string {
  const safeThreadId = threadId.replace(/[^a-zA-Z0-9_-]/g, "_").trim() || "thread";
  return path.join(appConfig.uploadTempRoot, safeThreadId);
}

function getLegacyThreadWorkspaceUploadDir(workspacePath: string): string {
  return path.join(workspacePath, ".uploads");
}

function getThreadWorkspaceUploadDir(workspacePath: string, threadId?: string): string {
  const normalizedThreadId = trimOrUndefined(threadId);
  if (!normalizedThreadId) {
    return getLegacyThreadWorkspaceUploadDir(workspacePath);
  }
  return path.join(
    workspacePath,
    ".agent-studio",
    "uploads",
    sanitizePathSegment(normalizedThreadId, "thread")
  );
}

function getThreadWorkspaceUploadDirs(workspacePath: string, threadId?: string): string[] {
  const dirs = [getThreadWorkspaceUploadDir(workspacePath, threadId), getLegacyThreadWorkspaceUploadDir(workspacePath)];
  return [...new Set(dirs)];
}

function shouldRemoveWorkspaceOnThreadHardDelete(threadId: string, workspacePath: string): boolean {
  const normalizedThreadId = sanitizePathSegment(threadId, "thread");
  return path.basename(path.resolve(workspacePath)) === `thread-${normalizedThreadId}`;
}

function ensureThreadUploadDirsInRunConfig(
  codexRunConfig: Record<string, unknown> | undefined,
  threadId: string,
  workspacePath: string
): Record<string, unknown> {
  return ensureThreadUploadInRunConfig(codexRunConfig, getThreadWorkspaceUploadDir(workspacePath, threadId));
}

async function createSession(
  options: SessionOptions,
  threadId?: string,
  timing?: RuntimeStartupTimer,
  resumeCodexThreadId?: string
) {
  const time = async <T>(
    name: string,
    action: () => Promise<T>,
    metadata?: Record<string, unknown>
  ): Promise<T> => (timing ? timing.time(name, action, metadata) : action());
  if (threadId) {
    await time("create_session.prepare_upload_dir", () =>
      fs.mkdir(getThreadWorkspaceUploadDir(options.workspace, threadId), { recursive: true })
    );
  }

  const sessionCodexRunConfig = withoutInternalRuntimeMetadata(
    threadId
      ? ensureThreadUploadDirsInRunConfig(options.codexRunConfig, threadId, options.workspace)
      : options.codexRunConfig
  );
  const initialTurnSkillInputs = await time("create_session.resolve_initial_skill_inputs", () =>
    resolvePortalTurnSkillInputs(enabledSkillSelectionsFromRunConfig(sessionCodexRunConfig))
  );
  const existingCodexHome = options.codexHome ?? codexHomeFromRunConfig(sessionCodexRunConfig);
  const materializedCodexHome =
    existingCodexHome
      ? { codexHome: existingCodexHome, codexRunConfig: withRunConfigCodexHome(sessionCodexRunConfig, existingCodexHome) }
      : (
          await time("create_session.materialize_shared_codex_home", () =>
            materializeSharedCodexHomeForRuntimeOwner({
              organizationId: options.organizationId,
              userId: options.userId,
              codexRunConfig: sessionCodexRunConfig
            })
          )
        ) ??
        await time("create_session.materialize_codex_home", () =>
          materializeCodexHomeForRunConfig({
            scopeId: threadId ? `thread-${threadId}` : `session-${randomUUID()}`,
            codexRunConfig: sessionCodexRunConfig
          })
        );
  const capabilityReconciliation = await time("create_session.reconcile_capabilities", () =>
    reconcileRuntimeHomeCapabilities({
      codexHome: materializedCodexHome.codexHome,
      codexRunConfig: materializedCodexHome.codexRunConfig,
      userId: options.userId
    })
  );
  if (existingCodexHome) {
    timing?.mark("create_session.reuse_codex_home", { threadId });
  }

  const providerSnapshot = await time("create_session.resolve_provider_snapshot", () =>
    resolveProviderSnapshot({
      existingSnapshot: options.providerSnapshot
    })
  );
  const runtimeLaunch = await time("create_session.resolve_launch_config", () =>
    resolveRuntimeLaunchConfig({
      userId: options.userId,
      workspace: options.workspace,
      codexRunConfig: materializedCodexHome.codexRunConfig
    })
  );
  const sessionRuntime = createRuntimeForProviderSnapshot(providerSnapshot, {
    configOverrides: runtimeLaunch.configOverrides,
    envOverrides: {
      ...(runtimeLaunch.envOverrides ?? {}),
      CODEX_HOME: materializedCodexHome.codexHome
    }
  });
  const normalizedResumeCodexThreadId = trimOrUndefined(resumeCodexThreadId);
  const started = normalizedResumeCodexThreadId
    ? await time("create_session.resume_live_runtime_thread", async () => {
        const liveThread = await sessionRuntime.resumeThreadWithOptions({
          threadId: normalizedResumeCodexThreadId,
          model: options.model,
          reasoningEffort: options.reasoningEffort,
          workspace: options.workspace,
          codexRunConfig: stripInternalRunConfigMetadata(runtimeLaunch.codexRunConfig),
          skills: initialTurnSkillInputs,
          skillRefresh: {
            cwds: [options.workspace],
            fingerprint: capabilityReconciliation.fingerprint
          }
        });
        const codexThreadId =
          typeof (liveThread as { id?: unknown })?.id === "string"
            ? trimOrUndefined((liveThread as { id?: string }).id)
            : undefined;
        return {
          liveThread,
          codexRunConfig: runtimeLaunch.codexRunConfig,
          codexThreadId: codexThreadId ?? normalizedResumeCodexThreadId
        };
      }, { codexThreadId: normalizedResumeCodexThreadId })
    : await time("create_session.start_live_runtime_thread", () =>
        startLiveRuntimeSession({
          runtime: sessionRuntime,
          model: options.model,
          reasoningEffort: options.reasoningEffort,
          workspace: options.workspace,
          codexRunConfig: runtimeLaunch.codexRunConfig,
          skills: initialTurnSkillInputs,
          skillRefresh: {
            cwds: [options.workspace],
            fingerprint: capabilityReconciliation.fingerprint
          }
        })
      );
  const codexRunConfig = started.codexRunConfig;
  const codexThreadId = started.codexThreadId;
  const session = await time("create_session.persist_runtime_session", () =>
    sessions.create({
      organizationId: options.organizationId,
      userId: options.userId,
      threadId,
      model: options.model,
      reasoningEffort: options.reasoningEffort,
      workspace: options.workspace,
      codexRunConfig,
      codexThreadId,
      providerSnapshot
    })
  );
  liveRuntimeThreads.set(session.sessionId, started.liveThread);
  return session;
}

async function replaceUserAgentLiveRuntimeSession(input: {
  currentUser: CurrentActor;
  session: SessionRecord;
  threadId: string;
  failedCodexThreadId?: string;
  error: unknown;
  logLabel: string;
}): Promise<{ session: SessionRecord; liveThread: LiveRuntimeThread }> {
  const userId = trimOrUndefined(input.session.userId) ?? input.currentUser.id;
  const codexRunConfig = withoutInternalRuntimeMetadata(
    ensureThreadUploadDirsInRunConfig(input.session.codexRunConfig, input.threadId, input.session.workspace)
  );
  await fs.mkdir(getThreadWorkspaceUploadDir(input.session.workspace, input.threadId), { recursive: true });
  const modeSelection = await resolveModeSelection({
    currentUser: input.currentUser,
    modeHint: modeIdFromRunConfig(codexRunConfig)
  });
  const materializedCodexHome = await materializeUserAgentCodexHomeForRunConfig({
    currentUser: input.currentUser,
    modeId: modeSelection.modeId,
    codexRunConfig
  });
  const providerSnapshot = await resolveProviderSnapshot({
    existingSnapshot: input.session.providerSnapshot,
    fallbackToLocalAuth: !input.session.providerSnapshot
  });
  const runtimeLaunch = await resolveRuntimeLaunchConfig({
    userId,
    workspace: input.session.workspace,
    codexRunConfig: materializedCodexHome.codexRunConfig
  });
  const sessionRuntime = createRuntimeForProviderSnapshot(providerSnapshot, {
    configOverrides: runtimeLaunch.configOverrides,
    envOverrides: {
      ...(runtimeLaunch.envOverrides ?? {}),
      CODEX_HOME: materializedCodexHome.codexHome
    }
  });
  console.warn(`${input.logLabel} replacing stale codex runtime session`, {
    threadId: input.threadId,
    sessionId: input.session.sessionId,
    failedCodexThreadId: input.failedCodexThreadId,
    detail: runtimeErrorDetail(input.error)
  });
  const updated = await replaceLiveRuntimeSession({
    runtime: sessionRuntime,
    liveRuntimeThreads,
    sessionId: input.session.sessionId,
    threadId: input.threadId,
    model: input.session.model,
    reasoningEffort: input.session.reasoningEffort,
    workspace: input.session.workspace,
    codexRunConfig: runtimeLaunch.codexRunConfig,
    persist: async (payload) =>
      sessions.update(input.session.sessionId, {
        model: payload.model,
        reasoningEffort: payload.reasoningEffort,
        workspace: payload.workspace,
        codexRunConfig: payload.codexRunConfig,
        codexThreadId: payload.codexThreadId,
        providerSnapshot
      })
  });
  const liveThread = liveRuntimeThreads.get(updated.sessionId);
  if (!liveThread) {
    throw new Error("Replacement Agent Studio runtime session is not available");
  }
  return { session: updated, liveThread };
}

async function latestCodexThreadIdForAgentThread(threadId: string): Promise<string | undefined> {
  const latestSession = await sessions.latestForThread(threadId).catch((error) => {
    console.warn("failed to resolve latest codex thread id for Agent Studio thread", {
      threadId,
      detail: error instanceof Error ? error.message : String(error)
    });
    return undefined;
  });
  return trimOrUndefined(latestSession?.codexThreadId);
}

async function resolveKnowledgeSetRunConfig(input: {
  currentUser: CurrentActor;
  workspacePath: string;
  knowledgeSetIds?: string[];
  codexRunConfig?: Record<string, unknown>;
}): Promise<Record<string, unknown> | undefined> {
  return runtimeKnowledgeSets.mergeSelectedKnowledgeSetsIntoRunConfig({
    organizationId: input.currentUser.organizationId,
    userId: input.currentUser.id,
    roleIds: roleIdsForActor(input.currentUser),
    departmentIds: await listDepartmentIdsForActor(input.currentUser),
    membershipType: input.currentUser.membershipType,
    workspacePath: input.workspacePath,
    knowledgeSetIds: input.knowledgeSetIds,
    codexRunConfig: input.codexRunConfig
  });
}

async function resolveWorkspaceAgentsMdContentForMode(modeId: string): Promise<string | undefined> {
  const normalizedModeId = trimOrUndefined(modeId);
  if (!normalizedModeId) return undefined;

  const agentMode = await agentModes.get(normalizedModeId);
  if (!agentMode) {
    return undefined;
  }

  const source = agentMode.instructionSources.find(
    (item) => item.sourceType === "workspace_agents_md" && trimOrUndefined(item.sourceRef)
  );
  if (!source) {
    return undefined;
  }
  return resolveWorkspaceAgentsMdContent(source.sourceRef);
}

function fingerprintWorkspaceAgentsMdContent(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

async function applyWorkspaceAgentsMdForMode(
  modeId: string,
  workspacePath: string
): Promise<{ fingerprint?: string }> {
  const content = await resolveWorkspaceAgentsMdContentForMode(modeId);
  if (!content) return {};
  await fs.mkdir(workspacePath, { recursive: true });
  await fs.writeFile(path.join(workspacePath, "AGENTS.md"), content, "utf8");
  return { fingerprint: fingerprintWorkspaceAgentsMdContent(content) };
}

const PORTAL_WORKSPACE_INSTRUCTIONS_START = "<!-- agent-studio:portal-workspace:start -->";
const PORTAL_WORKSPACE_INSTRUCTIONS_END = "<!-- agent-studio:portal-workspace:end -->";

async function applyPortalWorkspaceInstructions(
  workspacePath: string,
  materialized: { directoryName: string; fileCount: number; truncated: boolean }
): Promise<void> {
  const agentsMdPath = path.join(workspacePath, "AGENTS.md");
  const existing = await fs.readFile(agentsMdPath, "utf8").catch(() => "");
  const managedSectionPattern = new RegExp(
    `\\n?${PORTAL_WORKSPACE_INSTRUCTIONS_START}[\\s\\S]*?${PORTAL_WORKSPACE_INSTRUCTIONS_END}\\n?`,
    "g"
  );
  const base = existing.replace(managedSectionPattern, "\n").trimEnd();
  const managedSection = [
    PORTAL_WORKSPACE_INSTRUCTIONS_START,
    "## Portal user workspace",
    "",
    `The files selected by the user for this task are materialized in \`${materialized.directoryName}/\`.`,
    "Treat that directory like the user's working folder: read its files for context and edit them when the task requires it.",
    "New deliverables may be created in the runtime workspace; Agent Studio will version and surface eligible outputs in the task's file panel.",
    `Currently materialized files: ${materialized.fileCount}.`,
    ...(materialized.truncated
      ? [
          "The selected folder exceeded the safe per-run materialization limit. If a needed file is missing, ask the user to move it into a smaller folder or attach it to the task."
        ]
      : []),
    PORTAL_WORKSPACE_INSTRUCTIONS_END
  ].join("\n");
  await fs.writeFile(
    agentsMdPath,
    base ? `${base}\n\n${managedSection}\n` : `${managedSection}\n`,
    "utf8"
  );
}

async function resolveSessionOptions(
  input: {
    model?: string;
    reasoning_effort?: ReasoningEffort;
    knowledge_set_ids?: string[];
    codex_run_config?: Record<string, unknown>;
    providerSnapshot?: ManagedCodexProviderSnapshot;
  },
  currentUser: CurrentActor,
  workspacePath: string,
  modeId: string,
  runtimeProfile: PortalRuntimeOptionRunProfile,
  timing?: RuntimeStartupTimer
): Promise<SessionOptions> {
  const time = async <T>(
    name: string,
    action: () => Promise<T>,
    metadata?: Record<string, unknown>
  ): Promise<T> => (timing ? timing.time(name, action, metadata) : action());
  const [providerSnapshot, publishedSystemSettings, userReasoningEffort] = await Promise.all([
    time("resolve_session_options.resolve_provider_snapshot", () =>
      resolveProviderSnapshot({ existingSnapshot: input.providerSnapshot })
    ),
    time("resolve_session_options.load_system_settings", () => codexProviders.getPublishedSystemSettings()),
    users.getRuntimeReasoningEffort(currentUser.id)
  ]);
  const defaults = resolveManagedCodexDefaults({
    systemSettings: publishedSystemSettings,
    providerSnapshot,
    model: input.model,
    reasoningEffort: input.reasoning_effort,
    userReasoningEffort,
    runProfile: runtimeProfile
  });
  const enabledSkills = await time("resolve_session_options.resolve_enabled_skills", () =>
    resolveEnabledSkillsForMode({
      currentUser,
      modeId,
      codexRunConfig: input.codex_run_config
    })
  );
  const sourceCodexRunConfig = withExternalRunProfileBoundaries(
    withRunConfigEnabledSkillSelection(
      withRunConfigMode(input.codex_run_config, modeId),
      enabledSkills
    ),
    currentUser,
    runtimeProfile
  );
  await time("resolve_session_options.apply_workspace_agents_md", () =>
    applyWorkspaceAgentsMdForMode(modeId, workspacePath)
  );
  const resolvedCodexRunConfig = await time("resolve_session_options.resolve_knowledge_sets", () =>
    resolveKnowledgeSetRunConfig({
      currentUser,
      workspacePath,
      knowledgeSetIds: input.knowledge_set_ids,
      codexRunConfig: sourceCodexRunConfig
    }),
    { selectedKnowledgeSetCount: input.knowledge_set_ids?.length ?? 0 }
  );
  const materializedCodexHome = await time("resolve_session_options.materialize_codex_home", () =>
    materializeUserAgentCodexHomeForRunConfig({
      currentUser,
      modeId,
      codexRunConfig: resolvedCodexRunConfig
    }),
    { enabledSkillCount: enabledSkills.length }
  );
  return {
    userId: currentUser.id,
    organizationId: currentUser.organizationId,
    model: defaults.model,
    reasoningEffort: defaults.reasoningEffort,
    workspace: workspacePath,
    providerSnapshot,
    codexRunConfig: materializedCodexHome.codexRunConfig,
    codexHome: materializedCodexHome.codexHome
  };
}

async function assertChatAllowsNewSession(input: {
  currentUser: CurrentActor;
  model: string;
  threadId?: string;
  sessionId?: string;
  featureType: "chat";
}): Promise<void> {
  await subscriptionEntitlements.enforceChatAccess({
    currentUser: {
      id: input.currentUser.id,
      organizationId: input.currentUser.organizationId,
      organizationType: input.currentUser.organizationType,
      membershipType: input.currentUser.membershipType
    },
    model: input.model,
    threadId: input.threadId,
    sessionId: input.sessionId
  });

  const departmentId =
    trimOrUndefined(input.currentUser.organizationType) === "internal"
      ? await departmentMemberships.getPreferredDepartmentIdForUser(input.currentUser.id)
      : undefined;
  const decision = await quotaEvaluation.evaluate({
    organizationId: input.currentUser.organizationId,
    departmentId: departmentId ?? undefined,
    model: input.model,
    featureType: input.featureType,
    rollupDate: new Date()
  });
  if (decision.decision === "soft_block") {
    if (decision.policy && decision.thresholdValue !== undefined) {
      await alertEvaluation.evaluateQuotaResult({
        scopeType: decision.policy.scopeType,
        scopeId: decision.policy.scopeId,
        metricType: decision.policy.metricType,
        triggeredValue: decision.observedValue,
        thresholdValue: decision.thresholdValue
      });
    }
    throw new Error(QUOTA_ACCESS_DENIED_MESSAGE);
  }
}

async function ensureThreadSessionCore(
  currentUser: CurrentActor,
  threadId: string,
  patch?: {
    model?: string;
    reasoning_effort?: ReasoningEffort;
    knowledge_set_ids?: string[];
    selected_skill_ids?: string[];
    codex_run_config?: Record<string, unknown>;
    allow_mode_change?: boolean;
    force_run_profile_controls?: boolean;
    resume_codex_thread_id?: string;
  },
  timing?: RuntimeStartupTimer,
  enforcePortalSecurityDomain = false
) {
  const time = async <T>(
    name: string,
    action: () => Promise<T>,
    metadata?: Record<string, unknown>
  ): Promise<T> => (timing ? timing.time(name, action, metadata) : action());
  const thread = await time("ensure_thread_session.load_thread", () =>
    enforcePortalSecurityDomain
      ? getPortalOwnedThread(threadId, currentUser)
      : threads.getOwned(threadId, currentUser.id, currentUser.organizationId)
  );
  if (!thread) throw new Error("Thread does not exist");
  timing?.updateContext({
    threadId: thread.id,
    sessionId: thread.sessionId ?? undefined,
    model: thread.model ?? undefined
  });
  const existingSessionId = thread.sessionId;
  const active = existingSessionId
    ? await time("ensure_thread_session.load_active_session", () => sessions.get(existingSessionId))
    : undefined;
  const [providerSnapshot, publishedSystemSettings, userReasoningEffort] = await Promise.all([
    time("ensure_thread_session.resolve_provider_snapshot", () =>
      resolveProviderSnapshot({
        existingSnapshot: active?.providerSnapshot,
        fallbackToLocalAuth: Boolean(active && !active.providerSnapshot)
      })
    ),
    time("ensure_thread_session.load_system_settings", () => codexProviders.getPublishedSystemSettings()),
    users.getRuntimeReasoningEffort(currentUser.id)
  ]);

  const guardedIncomingCodexRunConfig = guardPortalThreadModeChange({
    persistedConfig: thread.codexRunConfig,
    incomingConfig: patch?.codex_run_config,
    allowModeChange: patch?.allow_mode_change
  });
  const sourceCodexRunConfig = mergeRunConfigPreservingThreadSkills(
    thread.codexRunConfig,
    guardedIncomingCodexRunConfig
  );
  const modeHint = modeIdFromRunConfig(sourceCodexRunConfig);
  const modeSelection = await time("ensure_thread_session.resolve_mode_selection", () =>
    resolveModeSelection({
      currentUser,
      modeHint
    }),
    { modeHint }
  );
  const scopedWorkspacePath = userAgentWorkspacePathForSelection({
    currentUser,
    selection: modeSelection,
    securityDomainId: thread.securityDomainId,
    threadId
  });
  const legacyScopedWorkspacePath = userAgentWorkspacePathForSelection({
    currentUser,
    selection: modeSelection,
    securityDomainId: thread.securityDomainId
  });
  const existingWorkspacePath = trimOrUndefined(thread.workspace);
  const workspacePath =
    enforcePortalSecurityDomain
      ? scopedWorkspacePath
      : thread.securityDomainId &&
          existingWorkspacePath &&
          path.resolve(existingWorkspacePath) !== path.resolve(legacyScopedWorkspacePath) &&
          path.basename(path.resolve(existingWorkspacePath)) !== `thread-${sanitizePathSegment(threadId, "thread")}`
        ? legacyScopedWorkspacePath
        : existingWorkspacePath || scopedWorkspacePath;
  if (
    !enforcePortalSecurityDomain &&
    thread.securityDomainId &&
    existingWorkspacePath &&
    path.resolve(existingWorkspacePath) !== path.resolve(workspacePath)
  ) {
    await time("ensure_thread_session.migrate_security_domain_workspace", async () => {
      const existingStat = await fs.stat(existingWorkspacePath).catch(() => undefined);
      if (existingStat?.isDirectory()) {
        await fs.mkdir(workspacePath, { recursive: true });
        await fs.cp(existingWorkspacePath, workspacePath, {
          recursive: true,
          force: false,
          errorOnExist: false
        });
      }
    });
  }
  await time("ensure_thread_session.prepare_workspace", () => fs.mkdir(workspacePath, { recursive: true }));
  const enabledSkills = patch?.selected_skill_ids
    ? await time("ensure_thread_session.resolve_turn_skills", () =>
        resolveSelectedSkillIdsForMode({
          currentUser,
          modeId: modeSelection.modeId,
          skillIds: patch.selected_skill_ids!
        })
      )
    : await time("ensure_thread_session.resolve_enabled_skills", () =>
        resolveEnabledSkillsForMode({
          currentUser,
          modeId: modeSelection.modeId,
          codexRunConfig: sourceCodexRunConfig
        })
      );
  const normalizedSourceCodexRunConfig = withRunConfigEnabledSkillSelection(
    withRunConfigMode(sourceCodexRunConfig, modeSelection.modeId),
    enabledSkills
  );
  const boundedSourceCodexRunConfig = patch?.force_run_profile_controls
    ? withRunProfileRuntimeControls(normalizedSourceCodexRunConfig, modeSelection.runtimeProfile)
    : withExternalRunProfileBoundaries(normalizedSourceCodexRunConfig, currentUser, modeSelection.runtimeProfile);
  const defaults = resolveManagedCodexDefaults({
    systemSettings: publishedSystemSettings,
    providerSnapshot,
    model: patch?.allow_mode_change ? patch.model || thread.model : thread.model,
    reasoningEffort: patch?.allow_mode_change
      ? patch.reasoning_effort || thread.reasoningEffort
      : thread.reasoningEffort,
    userReasoningEffort,
    runProfile: modeSelection.runtimeProfile
  });
  const desiredBaseCodexRunConfig = await time("ensure_thread_session.resolve_knowledge_sets", () =>
    resolveKnowledgeSetRunConfig({
      currentUser,
      workspacePath,
      knowledgeSetIds: patch?.knowledge_set_ids,
      codexRunConfig: boundedSourceCodexRunConfig
    }),
    { selectedKnowledgeSetCount: patch?.knowledge_set_ids?.length ?? 0 }
  );
  await time("ensure_thread_session.apply_workspace_agents_md", () =>
    applyWorkspaceAgentsMdForMode(modeSelection.modeId, workspacePath)
  );
  const materializedPortalWorkspace = await time(
    "ensure_thread_session.materialize_portal_workspace",
    () =>
      portalWorkspaces.materializeTaskWorkspace({
        actor: {
          userId: currentUser.id,
          organizationId: currentUser.organizationId,
          securityDomainId: thread.securityDomainId
        },
        threadId,
        runtimeWorkspacePath: workspacePath
      })
  );
  await time("ensure_thread_session.apply_portal_workspace_instructions", () =>
    applyPortalWorkspaceInstructions(workspacePath, materializedPortalWorkspace)
  );
  const desiredCodexRunConfig = ensureThreadUploadDirsInRunConfig(desiredBaseCodexRunConfig, threadId, workspacePath);
  const existingThreadCodexHome = codexHomeFromRunConfig(thread.codexRunConfig);
  const materializedCodexHome = existingThreadCodexHome
    ? {
        codexHome: existingThreadCodexHome,
        codexRunConfig: withRunConfigCodexHome(
          withRunConfigEnabledSkillSelection(desiredCodexRunConfig, []),
          existingThreadCodexHome
        )
      }
    : await time("ensure_thread_session.materialize_codex_home", () =>
        materializeUserAgentCodexHomeForRunConfig({
          currentUser,
          modeId: modeSelection.modeId,
          codexRunConfig: withRunConfigEnabledSkillSelection(desiredCodexRunConfig, [])
        }),
        { enabledSkillCount: enabledSkills.length }
      );
  const capabilityReconciliation = await time(
    "ensure_thread_session.reconcile_capabilities",
    () => reconcileRuntimeHomeCapabilities({
      codexHome: materializedCodexHome.codexHome,
      codexRunConfig: materializedCodexHome.codexRunConfig,
      userId: currentUser.id
    })
  );
  const sessionCodexRunConfig = withRunConfigCodexHome(
    desiredCodexRunConfig,
    materializedCodexHome.codexHome
  );

  const desired: SessionOptions = {
    organizationId: currentUser.organizationId,
    userId: thread.userId ?? currentUser.id,
    model: defaults.model,
    reasoningEffort: defaults.reasoningEffort,
    workspace: workspacePath,
    providerSnapshot,
    codexRunConfig: sessionCodexRunConfig,
    codexHome: materializedCodexHome.codexHome
  };
  const persistedThreadCodexRunConfig = withRunConfigCodexHome(
    desiredBaseCodexRunConfig,
    materializedCodexHome.codexHome
  );

  const shouldPersistNormalizedThread =
    thread.model !== desired.model ||
    thread.reasoningEffort !== desired.reasoningEffort ||
    thread.workspace !== desired.workspace ||
    stableJson(thread.codexRunConfig) !== stableJson(persistedThreadCodexRunConfig);

  if (
    patch?.model ||
    patch?.reasoning_effort ||
    patch?.knowledge_set_ids ||
    patch?.codex_run_config ||
    shouldPersistNormalizedThread
  ) {
    await time("ensure_thread_session.persist_normalized_thread", () =>
      threads.update(threadId, {
        model: desired.model,
        reasoningEffort: desired.reasoningEffort,
        workspace: desired.workspace,
        codexRunConfig: persistedThreadCodexRunConfig
      })
    );
  }

  let activeForComparison = active;
  let hasLiveRuntime = false;
  if (active) {
    if (liveRuntimeThreads.has(active.sessionId)) {
      hasLiveRuntime = true;
      await time("ensure_thread_session.refresh_automatic_skills", () =>
        runtime.refreshSkills(liveRuntimeThreads.get(active.sessionId)!, {
          cwds: [workspacePath],
          fingerprint: capabilityReconciliation.fingerprint
        })
      );
      timing?.mark("ensure_thread_session.live_runtime_cache_hit", { sessionId: active.sessionId });
    } else {
      timing?.mark("ensure_thread_session.live_runtime_cache_miss", { sessionId: active.sessionId });
      hasLiveRuntime = Boolean(await time("ensure_thread_session.restore_live_runtime", () =>
        restoreLiveRuntimeThread(active, timing)
      ));
      if (hasLiveRuntime) {
        activeForComparison = await time("ensure_thread_session.peek_restored_session", () =>
          sessions.peek(active.sessionId)
        ) ?? active;
      }
    }
  }
  if (!thread.codexThreadId && activeForComparison?.codexThreadId) {
    await time("ensure_thread_session.backfill_codex_thread_binding", () =>
      threads.update(threadId, { codexThreadId: activeForComparison!.codexThreadId })
    );
  }
  let runtimeCapabilitiesCurrent = true;
  if (activeForComparison) {
    const sessionForCapabilities = activeForComparison;
    runtimeCapabilitiesCurrent = await time("ensure_thread_session.check_runtime_capabilities", () =>
      sessionRuntimeCapabilitiesAreCurrent(sessionForCapabilities, desired.userId)
    );
  }
  const baseRuntimeChanged = Boolean(
    activeForComparison &&
    (
      activeForComparison.model !== desired.model ||
      activeForComparison.reasoningEffort !== desired.reasoningEffort ||
      activeForComparison.workspace !== desired.workspace ||
      stableJson(runtimeCapabilityComparableConfig(activeForComparison.codexRunConfig)) !==
        stableJson(runtimeCapabilityComparableConfig(desired.codexRunConfig))
    )
  );
  let refreshedRuntimeCapabilitiesCurrent = runtimeCapabilitiesCurrent;
  if (activeForComparison && hasLiveRuntime && !baseRuntimeChanged && !runtimeCapabilitiesCurrent) {
    const sessionToRefresh = activeForComparison;
    const refreshed = await time("ensure_thread_session.refresh_live_runtime", () =>
      refreshLiveRuntimeThread(sessionToRefresh)
    );
    if (refreshed) {
      activeForComparison = refreshed;
      refreshedRuntimeCapabilitiesCurrent = await time("ensure_thread_session.recheck_runtime_capabilities", () =>
        sessionRuntimeCapabilitiesAreCurrent(refreshed, desired.userId)
      );
    }
  }
  const changed =
    !activeForComparison ||
    !hasLiveRuntime ||
    activeForComparison.model !== desired.model ||
    activeForComparison.reasoningEffort !== desired.reasoningEffort ||
    activeForComparison.workspace !== desired.workspace ||
    stableJson(runtimeCapabilityComparableConfig(activeForComparison.codexRunConfig)) !==
      stableJson(runtimeCapabilityComparableConfig(desired.codexRunConfig)) ||
    !refreshedRuntimeCapabilitiesCurrent;

  if (!changed && activeForComparison) {
    timing?.mark("ensure_thread_session.reuse_active_session", { sessionId: activeForComparison.sessionId });
    return activeForComparison;
  }

  const onlyTurnScopedSettingsChanged = Boolean(
    activeForComparison &&
    hasLiveRuntime &&
    activeForComparison.workspace === desired.workspace &&
    stableJson(runtimeCapabilityComparableConfig(activeForComparison.codexRunConfig)) ===
      stableJson(runtimeCapabilityComparableConfig(desired.codexRunConfig)) &&
    refreshedRuntimeCapabilitiesCurrent
  );
  if (onlyTurnScopedSettingsChanged && activeForComparison) {
    const updated = await time("ensure_thread_session.update_turn_defaults", () =>
      sessions.update(activeForComparison.sessionId, {
        model: desired.model,
        reasoningEffort: desired.reasoningEffort,
        workspace: desired.workspace,
        codexRunConfig: desired.codexRunConfig,
        providerSnapshot: desired.providerSnapshot
      })
    );
    timing?.mark("ensure_thread_session.reuse_codex_thread", {
      sessionId: updated.sessionId,
      codexThreadId: updated.codexThreadId
    });
    return updated;
  }

  await time("ensure_thread_session.assert_chat_access", () =>
    assertChatAllowsNewSession({
      currentUser,
      model: desired.model,
      featureType: "chat"
    })
  );

  const resumeCodexThreadId = resolveCodexThreadContinuity({
    threadCodexThreadId: thread.codexThreadId,
    activeSessionCodexThreadId: activeForComparison?.codexThreadId,
    historicalSessionCodexThreadId: patch?.resume_codex_thread_id
  });

  if (enforcePortalSecurityDomain) {
    await time("ensure_thread_session.recheck_deploy_drain", () =>
      assertDeploymentAllowsRuntimeStart(getDeploymentDrainReason)
    );
  }

  if (active?.sessionId) {
    await time("ensure_thread_session.remove_stale_session", () => sessions.remove(active.sessionId));
    liveRuntimeThreads.delete(active.sessionId);
  }
  let sessionStartAttempt = 0;
  const startedSession = await startWithMissingCodexRolloutRecovery<SessionRecord>({
    resumeCodexThreadId,
    start: async (requestedCodexThreadId) => {
      sessionStartAttempt += 1;
      return await time(
        sessionStartAttempt === 1
          ? "ensure_thread_session.create_session"
          : "ensure_thread_session.create_replacement_session",
        () => createSession(desired, threadId, timing, requestedCodexThreadId)
      );
    },
    codexThreadId: (createdSession) => trimOrUndefined(createdSession.codexThreadId),
    persistRecoveredCodexThreadId: async (replacementCodexThreadId) => {
      await time("ensure_thread_session.persist_replacement_thread_binding", () =>
        threads.update(threadId, { codexThreadId: replacementCodexThreadId })
      );
    },
    rollbackRecovered: async (createdSession) => {
      liveRuntimeThreads.delete(createdSession.sessionId);
      await sessions.remove(createdSession.sessionId);
    },
    onRecover: ({ failedCodexThreadId, error }) => {
      timing?.mark("ensure_thread_session.recover_missing_rollout", {
        failedCodexThreadId,
        error: runtimeErrorDetail(error)
      });
      console.warn("Portal session replacing missing Codex rollout", {
        threadId,
        failedCodexThreadId,
        detail: runtimeErrorDetail(error)
      });
    }
  });
  const session = startedSession.value;
  const canonicalCodexThreadId = trimOrUndefined(thread.codexThreadId);
  const sessionCodexThreadId = trimOrUndefined(session.codexThreadId);
  assertCodexThreadContinuity({
    expectedCodexThreadId: startedSession.recovered
      ? sessionCodexThreadId
      : canonicalCodexThreadId ?? resumeCodexThreadId,
    observedCodexThreadId: sessionCodexThreadId,
    scope: "Agent thread"
  });
  if (!startedSession.recovered && !canonicalCodexThreadId && sessionCodexThreadId) {
    await time("ensure_thread_session.persist_codex_thread_binding", () =>
      threads.update(threadId, { codexThreadId: sessionCodexThreadId })
    );
  }
  timing?.updateContext({ sessionId: session.sessionId, model: session.model });
  return session;
}

/**
 * Serialize session recovery/creation per Agent Studio Thread. Multiple browser
 * retries can arrive while the first restore is still materializing its runtime;
 * allowing them to each remove/create a session races Codex thread ownership.
 */
async function ensureThreadSession(
  currentUser: CurrentActor,
  threadId: string,
  patch?: {
    model?: string;
    reasoning_effort?: ReasoningEffort;
    knowledge_set_ids?: string[];
    selected_skill_ids?: string[];
    codex_run_config?: Record<string, unknown>;
    allow_mode_change?: boolean;
    force_run_profile_controls?: boolean;
    resume_codex_thread_id?: string;
  },
  timing?: RuntimeStartupTimer,
  enforcePortalSecurityDomain = false
): Promise<SessionRecord> {
  const previous = threadSessionEnsureInFlight.get(threadId);
  const next = (previous ?? Promise.resolve())
    .catch(() => undefined)
    .then(() => withCodexThreadRuntimeLease(threadId, () => ensureThreadSessionCore(
      currentUser,
      threadId,
      patch,
      timing,
      enforcePortalSecurityDomain
    )));
  threadSessionEnsureInFlight.set(threadId, next);
  try {
    return await next;
  } finally {
    if (threadSessionEnsureInFlight.get(threadId) === next) {
      threadSessionEnsureInFlight.delete(threadId);
    }
  }
}

type DingTalkBotActor = {
  currentUser: CurrentActor;
  displayName?: string;
  dingtalkUserId?: string;
  dingtalkUnionId?: string;
};

type DingTalkBotSessionOptions = SessionOptions & {
  baseCodexRunConfig?: Record<string, unknown>;
};

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? trimOrUndefined(value) : undefined;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const items: string[] = [];
  for (const item of value) {
    const normalized = asString(item);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    items.push(normalized);
  }
  return items;
}

function mergeAdditionalDirectoriesForBot(
  codexRunConfig: Record<string, unknown>,
  additionalDirectories: string[]
): Record<string, unknown> {
  if (!additionalDirectories.length) return codexRunConfig;
  const next = { ...codexRunConfig };
  const current = asStringArray(next.additionalDirectories);
  const seen = new Set(current);
  for (const directory of additionalDirectories) {
    const normalized = trimOrUndefined(directory);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    current.push(normalized);
  }
  next.additionalDirectories = current;
  return next;
}

type ZendeskKnowledgeSetMount = {
  id: string;
  name: string;
  path: string;
  relativePath: string;
  manifestPath: string;
};

function uniqueZendeskKnowledgeSetSegment(input: { id: string; name: string }, used: Set<string>): string {
  const base = sanitizePathSegment(input.name || input.id, "knowledge-set");
  let segment = base;
  if (used.has(segment)) {
    segment = `${base}-${sanitizePathSegment(input.id, "set")}`;
  }
  used.add(segment);
  return segment;
}

type KnowledgeSetManifestText = { title: string; intro: string };

const ZENDESK_KNOWLEDGE_SET_MANIFEST: KnowledgeSetManifestText = {
  title: "Zendesk Mounted Knowledge Sets",
  intro: "This file is generated by Agent Studio for the current Zendesk integration workspace."
};

const ACTION_CONNECTOR_KNOWLEDGE_SET_MANIFEST: KnowledgeSetManifestText = {
  title: "Mounted Product Knowledge Sets",
  intro: "This file is generated by Bailey for this connector conversation."
};

async function prepareZendeskKnowledgeSetWorkspace(
  workspacePath: string,
  knowledgeSetInputs: Array<{ id: string; name: string; path: string }>,
  manifestText: KnowledgeSetManifestText = ZENDESK_KNOWLEDGE_SET_MANIFEST
): Promise<ZendeskKnowledgeSetMount[]> {
  const agentStudioRelativePath = ".agent-studio";
  const manifestRelativePath = path.posix.join(agentStudioRelativePath, "knowledge-sets.md");
  const agentStudioPath = path.join(workspacePath, agentStudioRelativePath);
  const linksRoot = path.join(agentStudioPath, "knowledge-sets");
  const manifestPath = path.join(workspacePath, manifestRelativePath);

  await fs.mkdir(agentStudioPath, { recursive: true });
  await fs.rm(linksRoot, { recursive: true, force: true });

  if (knowledgeSetInputs.length === 0) {
    await fs.rm(manifestPath, { force: true });
    return [];
  }

  await fs.mkdir(linksRoot, { recursive: true });

  const usedSegments = new Set<string>();
  const mountedKnowledgeSets: ZendeskKnowledgeSetMount[] = [];
  for (const knowledgeSet of knowledgeSetInputs) {
    await fs.access(knowledgeSet.path);
    const segment = uniqueZendeskKnowledgeSetSegment(knowledgeSet, usedSegments);
    const relativePath = path.posix.join(agentStudioRelativePath, "knowledge-sets", segment);
    const linkPath = path.join(workspacePath, relativePath);
    await fs.symlink(knowledgeSet.path, linkPath, "dir");
    mountedKnowledgeSets.push({
      ...knowledgeSet,
      relativePath,
      manifestPath: manifestRelativePath
    });
  }

  const manifestLines = [
    `# ${manifestText.title}`,
    "",
    manifestText.intro,
    "The knowledge sets below are read-only product documentation. A set that has `INDEX.md` at its root describes its own contents there.",
    "",
    "Knowledge sets:",
    ...mountedKnowledgeSets.flatMap((knowledgeSet) => [
      `- ${knowledgeSet.name}`,
      `  - id: ${knowledgeSet.id}`,
      `  - relative_path: ${knowledgeSet.relativePath}`,
      `  - absolute_path: ${knowledgeSet.path}`
    ]),
    ""
  ];
  await fs.writeFile(manifestPath, manifestLines.join("\n"), "utf8");

  return mountedKnowledgeSets;
}

async function resolveZendeskAgentRuntimeOptions(input: {
  settings: ZendeskIntegrationSettings;
  instanceId?: string;
  ticketId: string;
  runId: string;
  source: "webhook" | "manual";
}): Promise<{
  runtime: CodexRuntime;
  model: string;
  reasoningEffort: ReasoningEffort;
  workspace: string;
  codexRunConfig?: Record<string, unknown>;
  knowledgeSets?: ZendeskKnowledgeSetMount[];
  enabledSkills?: EnabledSkillSelection[];
}> {
  const agentModeId = trimOrUndefined(input.settings.agentModeId);
  if (!agentModeId) {
    throw new Error("Zendesk 集成未绑定 Agent Mode");
  }

  const agentMode = await agentModes.get(agentModeId);
  if (!agentMode || trimOrUndefined(agentMode.status) !== "active") {
    throw new Error("Zendesk 集成绑定的 Agent Mode 不存在或未启用");
  }

  const runProfile = await runProfiles.get(agentMode.runProfileId);
  if (!runProfile || trimOrUndefined(runProfile.status) !== "active") {
    throw new Error("Zendesk 集成绑定的 Agent Mode 对应 Run Profile 不存在或未启用");
  }

  const selectedModel = normalizeModel(runProfile.defaultModel || appConfig.defaultModel);
  const selectedReasoningEffort = normalizeReasoningEffortForModel(
    selectedModel,
    (runProfile.defaultReasoningEffort as ReasoningEffort | undefined) || appConfig.defaultReasoningEffort
  );
  const knowledgeSetIds = asStringArray(input.settings.knowledgeSetIds);
  const knowledgeSetMap = new Map(
    (await knowledgeSets.listSummaries())
      .filter((item) => trimOrUndefined(item.status) === "active" && trimOrUndefined(item.sourceType) === "managed_upload")
      .map((item) => [item.id, item] as const)
  );
  const selectedKnowledgeSets = knowledgeSetIds.map((knowledgeSetId) => {
    const knowledgeSet = knowledgeSetMap.get(knowledgeSetId);
    if (!knowledgeSet) {
      throw new Error("Zendesk 集成绑定的资料集不存在或未启用");
    }
    return {
      id: knowledgeSet.id,
      name: knowledgeSet.name,
      path: knowledgeSetStorage.resolveReadableMountPath(trimOrUndefined(knowledgeSet.storageKey) ?? knowledgeSet.id)
    };
  });

  const workspaceRoot = await resolveEffectiveSessionWorkspaceRootPath();
  const workspacePath = buildIntegrationAgentWorkspacePath({
    rootPath: workspaceRoot,
    provider: ZENDESK_CHANNEL,
    integrationInstanceId: input.instanceId || "legacy",
    modeId: agentModeId
  });
  await fs.mkdir(workspacePath, { recursive: true });
  await applyWorkspaceAgentsMdForMode(agentModeId, workspacePath);
  const mountedKnowledgeSets = await prepareZendeskKnowledgeSetWorkspace(workspacePath, selectedKnowledgeSets);
  const enabledSkills = await resolveEnabledSkillsForBotMode(agentModeId);
  const baseCodexRunConfig = mergeAdditionalDirectoriesForBot(
    withRunConfigEnabledSkillSelection(
      {
        sandboxMode: runProfile.sandboxMode,
        approvalPolicy: runProfile.approvalPolicy,
        networkAccessEnabled: runProfile.networkAccessEnabled,
        webSearchMode: runProfile.webSearchMode,
        mode: agentModeId
      },
      enabledSkills
    ),
    selectedKnowledgeSets.map((knowledgeSet) => knowledgeSet.path)
  );
  const materializedCodexHome = await materializeSharedIntegrationCodexHomeForRunConfig({
    provider: ZENDESK_CHANNEL,
    integrationInstanceId: input.instanceId || "legacy",
    modeId: agentModeId,
    codexRunConfig: baseCodexRunConfig
  });
  const runtimeLaunch = await resolveRuntimeLaunchConfig({
    workspace: workspacePath,
    codexRunConfig: materializedCodexHome.codexRunConfig
  });
  const providerSnapshot = await resolveProviderSnapshot();

  return {
    runtime: createRuntimeForProviderSnapshot(providerSnapshot, {
      configOverrides: runtimeLaunch.configOverrides,
      envOverrides: {
        ...(runtimeLaunch.envOverrides ?? {}),
        CODEX_HOME: materializedCodexHome.codexHome
      }
    }),
    model: selectedModel,
    reasoningEffort: selectedReasoningEffort,
    workspace: workspacePath,
    codexRunConfig: runtimeLaunch.codexRunConfig,
    knowledgeSets: mountedKnowledgeSets,
    enabledSkills
  };
}

const ZENDESK_CHANNEL = "zendesk";

type ZendeskAuditRuntimeOptions = {
  model: string;
  reasoningEffort: ReasoningEffort;
  workspace: string;
  codexRunConfig?: Record<string, unknown>;
};

type ZendeskAuditState = {
  threadId: string;
  userMessageId?: string;
  externalConversationKey?: string;
  acceptedAt?: string;
};

function zendeskConversationKey(input: {
  instanceId: string;
  ticketId: string;
  agentModeId: string;
}): string {
  return [ZENDESK_CHANNEL, input.instanceId, "ticket", input.ticketId, input.agentModeId].join(":");
}

function zendeskThreadExternalId(externalConversationKey: string): string {
  return `${externalConversationKey}:thread:${randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

function zendeskConversationTitle(context: ZendeskTicketContext): string {
  const subject = trimOrUndefined(context.ticket.subject);
  return subject ? `Zendesk #${context.ticket.id} - ${subject}` : `Zendesk #${context.ticket.id}`;
}

function zendeskThreadRunConfig(input: {
  runtime: ZendeskAuditRuntimeOptions;
  instanceId: string;
  ticketId: string;
  externalConversationKey: string;
}): Record<string, unknown> {
  return {
    ...(input.runtime.codexRunConfig ?? {}),
    channel: ZENDESK_CHANNEL,
    integrationInstanceId: input.instanceId,
    externalConversationKey: input.externalConversationKey,
    conversationType: "ticket",
    zendeskTicketId: input.ticketId
  };
}

function uploadedFileHint(input: {
  name: string;
  path?: string;
  relativePath?: string;
  mimeType?: string;
  bytes?: number;
}): string {
  const attrs = [
    `name=${JSON.stringify(input.name)}`,
    input.path ? `path=${JSON.stringify(input.path)}` : "",
    input.relativePath ? `relativePath=${JSON.stringify(input.relativePath)}` : "",
    input.mimeType ? `mimeType=${JSON.stringify(input.mimeType)}` : "",
    typeof input.bytes === "number" ? `bytes=${input.bytes}` : ""
  ].filter(Boolean);
  return `<uploaded_file ${attrs.join(" ")}>`;
}

function zendeskAttachmentKind(contentType?: string): "image" | "document" | "file" {
  const normalized = trimOrUndefined(contentType)?.toLowerCase() ?? "";
  if (normalized.startsWith("image/")) return "image";
  if (
    normalized === "application/pdf" ||
    normalized.includes("word") ||
    normalized.includes("excel") ||
    normalized.startsWith("text/")
  ) {
    return "document";
  }
  return "file";
}

function zendeskMessage(input: {
  id: string;
  role: "user" | "assistant";
  text: string;
  createdAt?: string | Date;
  metadata?: Record<string, unknown>;
  attachments?: ZendeskCommentPayload["attachments"];
  contentParts?: Array<Record<string, unknown>>;
}) {
  const createdAtText = input.createdAt instanceof Date ? undefined : trimOrUndefined(input.createdAt);
  const parsedCreatedAt =
    input.createdAt instanceof Date
      ? input.createdAt
      : createdAtText
        ? new Date(createdAtText)
        : undefined;
  const createdAt = parsedCreatedAt && !Number.isNaN(parsedCreatedAt.getTime())
    ? parsedCreatedAt.toISOString()
    : new Date().toISOString();
  const attachments = (input.attachments ?? [])
    .filter((attachment) => attachment.downloadStatus === "downloaded" && attachment.relativePath)
    .map((attachment) => ({
      type: zendeskAttachmentKind(attachment.contentType),
      name: attachment.fileName,
      contentType: attachment.contentType,
      content: [
        {
          type: "text",
          text: uploadedFileHint({
            name: attachment.fileName,
            path: attachment.localPath,
            relativePath: attachment.relativePath,
            mimeType: attachment.contentType,
            bytes: attachment.size
          })
        }
      ]
    }));
  return {
    id: input.id,
    role: input.role,
    content: [
      {
        type: "text",
        text: input.text
      },
      ...(input.contentParts ?? [])
    ],
    ...(attachments.length > 0 ? { attachments } : {}),
    createdAt,
    ...(input.role === "assistant" ? { status: { type: "completed" } } : {}),
    ...(input.metadata ? { metadata: input.metadata } : {})
  };
}

function latestPreparedZendeskComment(
  context: ZendeskTicketContext,
  requesterComment: ZendeskCommentPayload
): ZendeskCommentPayload {
  return context.comments.find((item) => item.id === requesterComment.id) ?? requesterComment;
}

function trimZendeskAuditText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

function shortenZendeskAuditText(value: unknown, max = 1800): string {
  const text = trimZendeskAuditText(value) ?? "";
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

function zendeskRequesterDisplay(context: ZendeskTicketContext): string | undefined {
  const requester = context.ticket.requester;
  const id = context.ticket.requesterId;
  const name = trimZendeskAuditText(requester?.name);
  const email = trimZendeskAuditText(requester?.email);
  const label = name && email ? `${name} <${email}>` : name || email || (id ? `Requester #${id}` : undefined);
  if (!label) return undefined;
  return id ? `${label} (ID ${id})` : label;
}

function zendeskExternalUserName(context: ZendeskTicketContext): string | undefined {
  const requester = context.ticket.requester;
  const id = context.ticket.requesterId;
  const name = trimZendeskAuditText(requester?.name);
  const email = trimZendeskAuditText(requester?.email);
  if (name && email) return `${name} <${email}>`;
  return name || email || (id ? `Requester #${id}` : undefined);
}

function zendeskAttachmentAuditLines(comment: ZendeskCommentPayload): string[] {
  if (comment.attachments.length === 0) return [];
  return comment.attachments.map((attachment) => {
    const bits = [
      attachment.fileName,
      attachment.contentType,
      attachment.size !== undefined ? `${attachment.size} bytes` : undefined,
      attachment.downloadStatus ? `status=${attachment.downloadStatus}` : undefined,
      attachment.relativePath ? `path=${attachment.relativePath}` : undefined,
      attachment.downloadReason ? `reason=${attachment.downloadReason}` : undefined
    ].filter(Boolean);
    return `  - ${bits.join(" | ")}`;
  });
}

function zendeskCommentAuditBlock(
  comment: ZendeskCommentPayload,
  requesterId?: number
): string {
  const author = comment.authorId === requesterId ? "requester" : `user:${comment.authorId || "unknown"}`;
  const visibility = comment.public ? "public" : "internal";
  const lines = [
    `- comment_id: ${comment.id}`,
    `  author: ${author}`,
    `  visibility: ${visibility}`,
    comment.createdAt ? `  created_at: ${comment.createdAt}` : undefined,
    `  body: ${shortenZendeskAuditText(comment.body, 1200) || "(empty)"}`,
    ...zendeskAttachmentAuditLines(comment)
  ];
  return lines.filter((line) => line !== undefined).join("\n");
}

function zendeskAuditInputSnapshot(input: {
  settings: ZendeskIntegrationSettings;
  context: ZendeskTicketContext;
  requesterComment: ZendeskCommentPayload;
  ticketId: string;
}): string {
  const preparedComment = latestPreparedZendeskComment(input.context, input.requesterComment);
  const recentComments = input.context.comments.slice(0, input.settings.maxCommentHistory);
  const attachmentCount = recentComments.reduce((sum, comment) => sum + comment.attachments.length, 0);
  return [
    `Zendesk Ticket #${input.ticketId}`,
    input.context.ticket.subject ? `主题：${input.context.ticket.subject}` : undefined,
    zendeskRequesterDisplay(input.context) ? `请求者：${zendeskRequesterDisplay(input.context)}` : undefined,
    "",
    "AI 输入上下文快照",
    "",
    "工单字段",
    `- 状态：${input.context.ticket.status || "未设置"}`,
    `- 优先级：${input.context.ticket.priority || "未设置"}`,
    `- 更新时间：${input.context.ticket.updatedAt || "未知"}`,
    `- 标签：${input.context.ticket.tags.length > 0 ? input.context.ticket.tags.join(", ") : "无"}`,
    `- 最近评论：${recentComments.length}/${input.settings.maxCommentHistory}`,
    `- 附件：${attachmentCount}`,
    "",
    "工单描述",
    shortenZendeskAuditText(input.context.ticket.description, 1600) || "(empty)",
    "",
    "本次触发的客户评论",
    zendeskCommentAuditBlock(preparedComment, input.context.ticket.requesterId),
    "",
    "最近评论上下文",
    recentComments.length > 0
      ? recentComments.map((comment) => zendeskCommentAuditBlock(comment, input.context.ticket.requesterId)).join("\n")
      : "(none)"
  ]
    .filter((line) => line !== undefined)
    .join("\n")
    .trim();
}

function zendeskRequesterMessageText(input: {
  context: ZendeskTicketContext;
  requesterComment: ZendeskCommentPayload;
  ticketId: string;
}): string {
  const preparedComment = latestPreparedZendeskComment(input.context, input.requesterComment);
  const attachmentLines =
    preparedComment.attachments.length > 0
      ? [
          "",
          `附件：${preparedComment.attachments.length} 个`,
          ...preparedComment.attachments.map((attachment) => `- ${attachment.fileName}${attachment.contentType ? ` (${attachment.contentType})` : ""}`)
        ]
      : [];
  return [
    `Zendesk Ticket #${input.ticketId}`,
    input.context.ticket.subject ? `主题：${input.context.ticket.subject}` : undefined,
    zendeskRequesterDisplay(input.context) ? `请求者：${zendeskRequesterDisplay(input.context)}` : undefined,
    "",
    "本次触发的客户评论",
    preparedComment.createdAt ? `时间：${preparedComment.createdAt}` : undefined,
    `评论 ID：${preparedComment.id}`,
    "",
    shortenZendeskAuditText(preparedComment.body, 2400) || (preparedComment.attachments.length > 0 ? "客户上传了附件。" : "(empty)"),
    ...attachmentLines
  ]
    .filter((line) => line !== undefined)
    .join("\n")
    .trim();
}

function zendeskInputSnapshotProcessRow(input: {
  settings: ZendeskIntegrationSettings;
  context: ZendeskTicketContext;
  requesterComment: ZendeskCommentPayload;
  ticketId: string;
  runId: string;
}): {
  id: string;
  kind: string;
  title: string;
  detail: string;
  at: string;
} {
  return {
    id: `zendesk-input-snapshot-${input.runId}`,
    kind: "meta",
    title: "AI 输入上下文快照",
    detail: zendeskAuditInputSnapshot(input),
    at: new Date().toISOString()
  };
}

function zendeskTraceBatchPart(
  rows: Array<{
    id?: string;
    kind?: string;
    title?: string;
    detail?: string;
    rawDetail?: string;
    at?: string;
  }> | undefined
): Record<string, unknown> | undefined {
  if (!Array.isArray(rows) || rows.length === 0) return undefined;
  return {
    type: "data",
    name: "codex_trace_batch",
    data: {
      batch_id: 1,
      open: false,
      active_row_id: "",
      rows: rows.map((row, index) => ({
        id: trimZendeskAuditText(row.id) ?? `zendesk-process-row-${index + 1}`,
        kind: trimZendeskAuditText(row.kind) ?? "process",
        title: trimZendeskAuditText(row.title) ?? "Zendesk process",
        detail: trimZendeskAuditText(row.detail),
        rawDetail: trimZendeskAuditText(row.rawDetail),
        at: trimZendeskAuditText(row.at)
      }))
    }
  };
}

async function ensureZendeskAuditThread(input: {
  settings: ZendeskIntegrationSettings;
  context: ZendeskTicketContext;
  requesterComment: ZendeskCommentPayload;
  instanceId?: string;
  ticketId: string;
  runtime: ZendeskAuditRuntimeOptions;
}): Promise<{
  thread: ThreadRecord;
  externalConversationKey: string;
  integration: { id: string; name: string; slug: string; organizationId?: string | null };
}> {
  const instanceId = trimOrUndefined(input.instanceId);
  if (!instanceId) {
    throw new Error("Zendesk 对话审计需要集成实例 ID");
  }

  const integration = await db.integrationInstance.findUnique({ where: { id: instanceId } });
  if (!integration) {
    throw new Error("Zendesk 集成实例不存在");
  }

  const agentModeId = trimOrUndefined(input.settings.agentModeId) ?? "default";
  const externalConversationKey = zendeskConversationKey({
    instanceId,
    ticketId: input.ticketId,
    agentModeId
  });
  const binding = await conversationRecords.getExternalConversationBinding(externalConversationKey);
  let thread = binding ? await threads.get(binding.threadId, integration.organizationId ?? undefined) : undefined;

  const runConfig = zendeskThreadRunConfig({
    runtime: input.runtime,
    instanceId,
    ticketId: input.ticketId,
    externalConversationKey
  });
  const existingThreadCodexHome = codexHomeFromRunConfig(runConfig);
  const persistedRunConfig = existingThreadCodexHome
    ? withRunConfigCodexHome(runConfig, existingThreadCodexHome)
    : (
        await materializeSharedIntegrationCodexHomeForRunConfig({
          provider: ZENDESK_CHANNEL,
          integrationInstanceId: instanceId,
          modeId: agentModeId,
          codexRunConfig: runConfig
        })
      ).codexRunConfig;
  const title = zendeskConversationTitle(input.context);
  if (!thread) {
    const threadId = randomUUID().replace(/-/g, "");
    thread = await threads.create({
      id: threadId,
      organizationId: integration.organizationId ?? undefined,
      title,
      externalId: zendeskThreadExternalId(externalConversationKey),
      model: input.runtime.model,
      reasoningEffort: input.runtime.reasoningEffort,
      workspace: input.runtime.workspace,
      codexRunConfig: persistedRunConfig
    });
  } else {
    const shouldUpdateThread =
      thread.title !== title ||
      thread.model !== input.runtime.model ||
      thread.reasoningEffort !== input.runtime.reasoningEffort ||
      thread.workspace !== input.runtime.workspace ||
      stableJson(thread.codexRunConfig) !== stableJson(persistedRunConfig);
    if (shouldUpdateThread) {
      thread = await threads.update(thread.id, {
        title,
        model: input.runtime.model,
        reasoningEffort: input.runtime.reasoningEffort,
        workspace: input.runtime.workspace,
        codexRunConfig: persistedRunConfig
      });
    }
  }

  const preparedComment = latestPreparedZendeskComment(input.context, input.requesterComment);
  const messageAt = preparedComment.createdAt ? new Date(preparedComment.createdAt) : new Date();
  await conversationRecords.upsertExternalConversation({
    organizationId: integration.organizationId ?? null,
    integrationInstanceId: integration.id,
    threadId: thread.id,
    channel: ZENDESK_CHANNEL,
    externalConversationKey,
    externalConversationId: input.ticketId,
    conversationType: "ticket",
    agentModeId,
    externalUserId: input.context.ticket.requesterId ? String(input.context.ticket.requesterId) : undefined,
    externalUserName: zendeskExternalUserName(input.context),
    botName: integration.name,
    lastExternalMessageId: String(preparedComment.id),
    lastMessageAt: Number.isNaN(messageAt.getTime()) ? new Date() : messageAt,
    metadata: {
      integrationSlug: integration.slug,
      ticketId: input.ticketId,
      ticketSubject: input.context.ticket.subject,
      ticketStatus: input.context.ticket.status,
      requesterId: input.context.ticket.requesterId,
      requesterName: input.context.ticket.requester?.name,
      requesterEmail: input.context.ticket.requester?.email,
      requesterOrganization: input.context.ticket.requester?.organizationName,
      requesterCountryRegion: input.context.ticket.requester?.countryRegion,
      ticketUrl: input.settings.zendeskBaseUrl
        ? `${input.settings.zendeskBaseUrl}/agent/tickets/${encodeURIComponent(input.ticketId)}`
        : undefined
    }
  });

  return {
    thread,
    externalConversationKey,
    integration: {
      id: integration.id,
      name: integration.name,
      slug: integration.slug,
      organizationId: integration.organizationId
    }
  };
}

async function syncZendeskConversationBeforeAgentRun(input: {
  settings: ZendeskIntegrationSettings;
  context: ZendeskTicketContext;
  requesterComment: ZendeskCommentPayload;
  instanceId?: string;
  ticketId: string;
  runId: string;
  source: "webhook" | "manual";
  runtime: ZendeskAuditRuntimeOptions;
}): Promise<ZendeskAuditState | undefined> {
  const ensured = await ensureZendeskAuditThread(input);
  const preparedComment = latestPreparedZendeskComment(input.context, input.requesterComment);
  const userMessageId = `zendesk-requester-${preparedComment.id}`;
  const userText = zendeskRequesterMessageText(input);
  const acceptedAt = new Date().toISOString();
  const zendeskParentId = await resolveExistingConversationParentId(ensured.thread.id, ensured.thread.headId);

  const updated = await conversationRecords.appendMessage({
    threadId: ensured.thread.id,
    parentId: zendeskParentId,
    message: zendeskMessage({
      id: userMessageId,
      role: "user",
      text: userText,
      createdAt: preparedComment.createdAt,
      attachments: preparedComment.attachments,
      metadata: {
        channel: ZENDESK_CHANNEL,
        integrationInstanceId: ensured.integration.id,
        integrationSlug: ensured.integration.slug,
        externalConversationKey: ensured.externalConversationKey,
        ticketId: input.ticketId,
        ticketSubject: input.context.ticket.subject,
        requesterName: input.context.ticket.requester?.name,
        requesterEmail: input.context.ticket.requester?.email,
        requesterCommentId: preparedComment.id,
        source: input.source,
        runId: input.runId
      }
    }),
    runConfig: {
      channel: ZENDESK_CHANNEL,
      integrationInstanceId: ensured.integration.id,
      externalConversationKey: ensured.externalConversationKey,
      conversationType: "ticket",
      zendeskTicketId: input.ticketId,
      runId: input.runId
    }
  });
  const zendeskClaim = await conversationRecords.claimTurnDelivery({
    threadId: updated.id,
    userMessageId,
    runId: input.runId,
    channel: ZENDESK_CHANNEL,
    acceptedAt
  });
  if (zendeskClaim.outcome === "superseded") {
    throw new Error("Zendesk run was superseded before agent execution");
  }

  return {
    threadId: updated.id,
    userMessageId,
    externalConversationKey: ensured.externalConversationKey,
    acceptedAt
  };
}

function zendeskDecisionLabel(decision: ZendeskAgentDecision["decision"]): string {
  if (decision === "public_reply") return "公开回复";
  if (decision === "internal_note") return "内部备注";
  return "转人工";
}

function zendeskAssistantAuditText(input: {
  answerText: string;
  decision: ZendeskAgentDecision;
  action: {
    mode: "skip" | "comment";
    publicReply?: boolean;
    body?: string;
    detail: string;
    decision: ZendeskAgentDecision["decision"];
  };
  commentId?: number;
}): string {
  const heading =
    input.action.mode === "skip"
      ? "AI 本次未写入 Zendesk。"
      : input.action.publicReply
        ? "AI 已写入 Zendesk 公开回复。"
        : "AI 已写入 Zendesk 内部备注。";
  const body = trimOrUndefined(input.action.body) ?? trimOrUndefined(input.decision.internalNote) ?? trimOrUndefined(input.answerText);
  const preview = trimOrUndefined(input.decision.publicReplyPreview);
  const shouldAppendPreview = preview ? !body || !body.includes(preview) : false;
  return [
    heading,
    "",
    body,
    shouldAppendPreview ? "" : undefined,
    shouldAppendPreview ? "公开回复预览（未发送）：" : undefined,
    shouldAppendPreview ? preview : undefined,
    "",
    `决策：${zendeskDecisionLabel(input.action.decision)}`,
    `处理结果：${input.action.detail}`,
    input.decision.confidence !== undefined ? `置信度：${Math.round(input.decision.confidence * 100)}%` : undefined,
    input.decision.reasons?.length ? `原因：${input.decision.reasons.join("；")}` : undefined,
    input.commentId ? `Zendesk 评论 ID：${input.commentId}` : undefined
  ]
    .filter((line) => line !== undefined)
    .join("\n")
    .trim();
}

async function syncZendeskConversationAfterAgentRun(input: {
  settings: ZendeskIntegrationSettings;
  context: ZendeskTicketContext;
  requesterComment: ZendeskCommentPayload;
  audit?: ZendeskAuditState;
  instanceId?: string;
  ticketId: string;
  runId: string;
  source: "webhook" | "manual";
  runtime: ZendeskAuditRuntimeOptions;
  answerText: string;
  decision: ZendeskAgentDecision;
  action: {
    mode: "skip" | "comment";
    publicReply?: boolean;
    body?: string;
    status: string;
    detail: string;
    decision: ZendeskAgentDecision["decision"];
  };
  commentId?: number;
  codexThreadId?: string;
  processRows?: Array<{
    id?: string;
    kind?: string;
    title?: string;
    detail?: string;
    rawDetail?: string;
    at?: string;
  }>;
  processContentParts?: Record<string, unknown>[];
}): Promise<void> {
  const audit =
    input.audit ??
    (await syncZendeskConversationBeforeAgentRun({
      settings: input.settings,
      context: input.context,
      requesterComment: input.requesterComment,
      instanceId: input.instanceId,
      ticketId: input.ticketId,
      runId: input.runId,
      source: input.source,
      runtime: input.runtime
    }));
  if (!audit?.threadId) return;

  const inputSnapshotRow = zendeskInputSnapshotProcessRow(input);
  const processRows = [
    inputSnapshotRow,
    ...(input.processRows ?? []).filter((row) => row.id !== inputSnapshotRow.id && row.title !== inputSnapshotRow.title)
  ];
  const tracePart = zendeskTraceBatchPart(processRows);
  const contentParts = [
    ...(input.processContentParts ?? []),
    ...(tracePart ? [tracePart] : [])
  ];
  if (!audit.userMessageId) return;
  await conversationRecords.finalizeTurnDelivery({
    threadId: audit.threadId,
    userMessageId: audit.userMessageId,
    runId: input.runId,
    channel: ZENDESK_CHANNEL,
    acceptedAt: audit.acceptedAt,
    status: "completed",
    assistant: {
      parentId: audit.userMessageId,
      message: zendeskMessage({
        id: `zendesk-agent-${input.runId}`,
        role: "assistant",
        text: zendeskAssistantAuditText(input),
        contentParts: contentParts.length > 0 ? contentParts : undefined,
        metadata: {
          channel: ZENDESK_CHANNEL,
          integrationInstanceId: input.instanceId,
          externalConversationKey: audit.externalConversationKey,
          ticketId: input.ticketId,
          runId: input.runId,
          decision: input.decision.decision,
          publicReplyPreview: input.decision.publicReplyPreview,
          actionStatus: input.action.status,
          zendeskCommentId: input.commentId,
          codexThreadId: input.codexThreadId
        }
      }),
      runConfig: {
        channel: ZENDESK_CHANNEL,
        integrationInstanceId: input.instanceId,
        externalConversationKey: audit.externalConversationKey,
        conversationType: "ticket",
        zendeskTicketId: input.ticketId,
        runId: input.runId,
        codexThreadId: input.codexThreadId
      }
    }
  });

  if (audit.externalConversationKey) {
    await conversationRecords.touchExternalConversation({
      externalConversationKey: audit.externalConversationKey,
      lastExternalMessageId: String(input.requesterComment.id),
      lastMessageAt: input.requesterComment.createdAt ?? new Date(),
      metadata: {
        ticketId: input.ticketId,
        ticketSubject: input.context.ticket.subject,
        ticketStatus: input.context.ticket.status,
        lastRunId: input.runId,
        lastDecision: input.decision.decision,
        lastActionStatus: input.action.status,
        codexThreadId: input.codexThreadId,
        zendeskCommentId: input.commentId,
        requesterId: input.context.ticket.requesterId,
        requesterName: input.context.ticket.requester?.name,
        requesterEmail: input.context.ticket.requester?.email,
        requesterOrganization: input.context.ticket.requester?.organizationName,
        requesterCountryRegion: input.context.ticket.requester?.countryRegion,
        ticketUrl: input.settings.zendeskBaseUrl
          ? `${input.settings.zendeskBaseUrl}/agent/tickets/${encodeURIComponent(input.ticketId)}`
          : undefined
      }
    });
  }
}

type ZendeskServiceDependencies = NonNullable<ConstructorParameters<typeof ZendeskIntegrationService>[0]>;
type ZendeskRuntimeSessionBridge = NonNullable<ZendeskServiceDependencies["runtimeSession"]>;
type ZendeskRuntimeSessionInput = Parameters<ZendeskRuntimeSessionBridge["acquire"]>[0];
type ZendeskRuntimeSessionLease = NonNullable<Awaited<ReturnType<ZendeskRuntimeSessionBridge["acquire"]>>>;

async function resolveZendeskRuntimeSessionThread(
  input: ZendeskRuntimeSessionInput
): Promise<ThreadRecord | undefined> {
  const threadId = trimOrUndefined(input.audit?.threadId);
  if (!threadId) return undefined;
  const integration = input.instanceId
    ? await db.integrationInstance.findUnique({ where: { id: input.instanceId } })
    : null;
  return await threads.get(threadId, integration?.organizationId ?? undefined);
}

function zendeskDesiredRuntimeConfig(input: ZendeskRuntimeSessionInput, thread: ThreadRecord): Record<string, unknown> | undefined {
  return ensureThreadUploadDirsInRunConfig(input.runtimeOptions.codexRunConfig, thread.id, input.runtimeOptions.workspace);
}

async function materializeZendeskRuntimeConfig(input: ZendeskRuntimeSessionInput, thread: ThreadRecord): Promise<{
  codexHome: string;
  codexRunConfig?: Record<string, unknown>;
  capabilityFingerprint: string;
}> {
  await fs.mkdir(getThreadWorkspaceUploadDir(input.runtimeOptions.workspace, thread.id), { recursive: true });
  const codexRunConfig = zendeskDesiredRuntimeConfig(input, thread);
  const materialized = await materializeSharedIntegrationCodexHomeForRunConfig({
    provider: ZENDESK_CHANNEL,
    integrationInstanceId: input.instanceId || "legacy",
    modeId: modeIdFromRunConfig(codexRunConfig) ?? "default",
    codexRunConfig
  });
  const capabilities = await reconcileRuntimeHomeCapabilities({
    codexHome: materialized.codexHome,
    codexRunConfig: materialized.codexRunConfig,
    userId: thread.userId
  });
  return {
    ...materialized,
    capabilityFingerprint: capabilities.fingerprint
  };
}

async function startZendeskRuntimeSession(
  input: ZendeskRuntimeSessionInput,
  thread: ThreadRecord,
  status: ZendeskRuntimeSessionLease["status"],
  existingProviderSnapshot?: ManagedCodexProviderSnapshot,
  resumeCodexThreadId?: string
): Promise<ZendeskRuntimeSessionLease> {
  const providerSnapshot = await resolveProviderSnapshot({
    existingSnapshot: existingProviderSnapshot
  });
  const materializedCodexHome = await materializeZendeskRuntimeConfig(input, thread);
  const runtimeLaunch = await resolveRuntimeLaunchConfig({
    userId: thread.userId ?? undefined,
    workspace: input.runtimeOptions.workspace,
    codexRunConfig: materializedCodexHome.codexRunConfig
  });
  const sessionRuntime = createRuntimeForProviderSnapshot(providerSnapshot, {
    configOverrides: runtimeLaunch.configOverrides,
    envOverrides: {
      ...(runtimeLaunch.envOverrides ?? {}),
      CODEX_HOME: materializedCodexHome.codexHome
    }
  });
  const normalizedResumeCodexThreadId = trimOrUndefined(resumeCodexThreadId);
  const started = normalizedResumeCodexThreadId
    ? await sessionRuntime.resumeThreadWithOptions({
        threadId: normalizedResumeCodexThreadId,
        model: input.runtimeOptions.model,
        reasoningEffort: input.runtimeOptions.reasoningEffort,
        workspace: input.runtimeOptions.workspace,
        codexRunConfig: stripInternalRunConfigMetadata(runtimeLaunch.codexRunConfig),
        skillRefresh: {
          cwds: [input.runtimeOptions.workspace],
          fingerprint: materializedCodexHome.capabilityFingerprint
        }
      }).then((liveThread) => ({
        liveThread,
        codexRunConfig: runtimeLaunch.codexRunConfig,
        codexThreadId: trimOrUndefined((liveThread as { id?: string }).id) ?? normalizedResumeCodexThreadId
      }))
    : await startLiveRuntimeSession({
        runtime: sessionRuntime,
        model: input.runtimeOptions.model,
        reasoningEffort: input.runtimeOptions.reasoningEffort,
        workspace: input.runtimeOptions.workspace,
        codexRunConfig: runtimeLaunch.codexRunConfig,
        skillRefresh: {
          cwds: [input.runtimeOptions.workspace],
          fingerprint: materializedCodexHome.capabilityFingerprint
        }
      });
  const session = await sessions.create({
    organizationId: thread.organizationId,
    userId: thread.userId,
    threadId: thread.id,
    model: input.runtimeOptions.model,
    reasoningEffort: input.runtimeOptions.reasoningEffort,
    workspace: input.runtimeOptions.workspace,
    codexRunConfig: started.codexRunConfig,
    codexThreadId: started.codexThreadId,
    providerSnapshot
  });
  liveRuntimeThreads.set(session.sessionId, started.liveThread);
  return {
    thread: started.liveThread,
    sessionId: session.sessionId,
    codexThreadId: started.codexThreadId,
    status,
    detail: `thread_id: ${thread.id}`
  };
}

async function ensureZendeskRuntimeSession(input: ZendeskRuntimeSessionInput): Promise<ZendeskRuntimeSessionLease | undefined> {
  const thread = await resolveZendeskRuntimeSessionThread(input);
  if (!thread) return undefined;

  const active = thread.sessionId ? await sessions.get(thread.sessionId) : undefined;
  const liveThread = active ? liveRuntimeThreads.get(active.sessionId) || await restoreLiveRuntimeThread(active) : undefined;
  const materializedCodexHome = await materializeZendeskRuntimeConfig(input, thread);
  if (liveThread) {
    await runtime.refreshSkills(liveThread, {
      cwds: [input.runtimeOptions.workspace],
      fingerprint: materializedCodexHome.capabilityFingerprint
    });
  }
  const changed =
    !active ||
    !liveThread ||
    active.model !== input.runtimeOptions.model ||
    active.reasoningEffort !== input.runtimeOptions.reasoningEffort ||
    active.workspace !== input.runtimeOptions.workspace ||
    stableJson(active.codexRunConfig) !== stableJson(materializedCodexHome.codexRunConfig);

  if (!changed && active && liveThread) {
    return {
      thread: liveThread,
      sessionId: active.sessionId,
      codexThreadId: active.codexThreadId,
      status: "restored",
      detail: `thread_id: ${thread.id}`
    };
  }

  const resumeCodexThreadId = await resolveCodexThreadContinuityWithHistory({
    threadCodexThreadId: thread.codexThreadId,
    activeSessionCodexThreadId: active?.codexThreadId,
    loadHistoricalSessionCodexThreadId: () => latestCodexThreadIdForAgentThread(thread.id)
  });

  if (active?.sessionId) {
    await sessions.remove(active.sessionId);
    liveRuntimeThreads.delete(active.sessionId);
  }

  const started = await startZendeskRuntimeSession(
    input,
    thread,
    "started",
    active?.providerSnapshot,
    resumeCodexThreadId
  );
  assertCodexThreadContinuity({
    expectedCodexThreadId: resumeCodexThreadId,
    observedCodexThreadId: started.codexThreadId,
    scope: "Zendesk conversation"
  });
  return started;
}

async function replaceZendeskRuntimeSession(input: ZendeskRuntimeSessionInput): Promise<ZendeskRuntimeSessionLease | undefined> {
  const thread = await resolveZendeskRuntimeSessionThread(input);
  if (!thread) return undefined;
  const active = thread.sessionId ? await sessions.get(thread.sessionId) : undefined;
  if (active?.sessionId) {
    await sessions.remove(active.sessionId);
    liveRuntimeThreads.delete(active.sessionId);
  }
  return await startZendeskRuntimeSession(input, thread, "replaced", active?.providerSnapshot);
}

function createZendeskRuntimeSessionBridge(): ZendeskRuntimeSessionBridge {
  return {
    async acquire(input) {
      return await ensureZendeskRuntimeSession(input);
    },
    async replace(input) {
      return await replaceZendeskRuntimeSession(input);
    },
    async persistCodexThreadId(input) {
      const sessionId = trimOrUndefined(input.lease.sessionId);
      const codexThreadId = trimOrUndefined(input.codexThreadId);
      if (!sessionId || !codexThreadId || trimOrUndefined(input.lease.codexThreadId) === codexThreadId) {
        return undefined;
      }
      const updated = await sessions.update(sessionId, { codexThreadId });
      return {
        ...input.lease,
        codexThreadId: updated.codexThreadId
      };
    }
  };
}

function dingtalkMessageCreatedAt(value: unknown): Date {
  const numeric = Number(value);
  if (Number.isFinite(numeric) && numeric > 0) {
    const milliseconds = numeric < 10_000_000_000 ? numeric * 1000 : numeric;
    const parsed = new Date(milliseconds);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

function dingtalkConversationScope(conversationType: string | undefined): "single" | "group" {
  return conversationType === "1" ? "single" : "group";
}

function dingtalkConversationKey(input: {
  instanceId: string;
  conversationType?: string;
  conversationId: string;
  agentModeId: string;
}): string {
  return [
    DINGTALK_BOT_CHANNEL,
    input.instanceId,
    dingtalkConversationScope(input.conversationType),
    input.conversationId,
    input.agentModeId
  ].join(":");
}

function dingtalkThreadExternalId(externalConversationKey: string): string {
  return `${externalConversationKey}:thread:${randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

function dingtalkMessage(input: {
  id: string;
  role: "user" | "assistant";
  text: string;
  createdAt?: Date;
  metadata?: Record<string, unknown>;
  contentParts?: Record<string, unknown>[];
}) {
  return {
    id: input.id,
    role: input.role,
    content: [
      {
        type: "text",
        text: input.text
      },
      ...(input.contentParts ?? [])
    ],
    createdAt: (input.createdAt ?? new Date()).toISOString(),
    ...(input.role === "assistant" ? { status: { type: "completed" } } : {}),
    ...(input.metadata ? { metadata: input.metadata } : {})
  };
}

function dingtalkRuntimePrompt(input: {
  text: string;
  scope: "single" | "group";
  senderNick?: string;
  senderStaffId?: string;
  conversationId: string;
}): string {
  const senderLabel = [input.senderNick, input.senderStaffId ? `ID: ${input.senderStaffId}` : ""].filter(Boolean).join(" / ");
  if (input.scope === "group") {
    return [
      "这条消息来自钉钉群聊中的 @ 机器人对话。",
      senderLabel ? `发言人：${senderLabel}` : undefined,
      `群会话 ID：${input.conversationId}`,
      "请直接回复这位发言人的最新问题。",
      "",
      input.text
    ]
      .filter((line) => line !== undefined)
      .join("\n");
  }
  return [
    "这条消息来自钉钉单聊机器人。",
    senderLabel ? `用户：${senderLabel}` : undefined,
    "",
    input.text
  ]
    .filter((line) => line !== undefined)
    .join("\n");
}

function dingtalkConversationTitle(input: {
  scope: "single" | "group";
  senderNick?: string;
  conversationId: string;
}): string {
  const label = trimOrUndefined(input.senderNick) ?? input.conversationId;
  return input.scope === "single" ? `钉钉单聊 - ${label}` : `钉钉群聊 - ${label}`;
}

async function findUserByDingTalkUserId(dingtalkUserId?: string): Promise<Awaited<ReturnType<UserRepository["getById"]>>> {
  const normalized = trimOrUndefined(dingtalkUserId);
  if (!normalized) return undefined;
  const row = await (db as unknown as {
    user: {
      findFirst(args: {
        where: { dingtalkUserId?: string; status?: string };
        orderBy?: { createdAt?: "asc" | "desc" };
      }): Promise<{ id: string } | null>;
    };
  }).user.findFirst({
    where: { dingtalkUserId: normalized, status: "active" },
    orderBy: { createdAt: "asc" }
  });
  return row?.id ? users.getById(row.id) : undefined;
}

async function resolveDingTalkBotActor(input: DingTalkBotIncomingMessage): Promise<DingTalkBotActor | undefined> {
  const senderStaffId = trimOrUndefined(input.robotMessage.senderStaffId);
  let user = await findUserByDingTalkUserId(senderStaffId);
  let dingtalkUnionId = trimOrUndefined(user?.externalId);

  if (!user && input.instance.robot.autoSyncUsers && senderStaffId) {
    const profile = await createDingTalkClient({
      clientId: input.instance.clientId,
      clientSecret: input.instance.clientSecret,
      apiBaseUrl: input.instance.apiBaseUrl
    }).getUser({ userId: senderStaffId });
    if (profile?.unionId) {
      user = await users.upsertFromDingTalk({
        unionId: profile.unionId,
        userId: profile.userId,
        openId: profile.openId,
        corpId: profile.corpId,
        email: profile.email,
        displayName: profile.displayName
      });
      dingtalkUnionId = profile.unionId;
    }
  }

  if (!user || user.status !== "active") {
    return undefined;
  }
  let activeUser = user;

  const memberships = await organizationMemberships.listActiveForUser(activeUser.id);
  let preferredMembership =
    memberships.find((item) => item.organizationId === activeUser.primaryOrganizationId) ||
    memberships.find((item) => item.organizationId === input.instance.organizationId) ||
    memberships[0];
  let organization =
    preferredMembership?.organization ||
    (activeUser.primaryOrganizationId ? await organizations.getById(activeUser.primaryOrganizationId) : undefined) ||
    (input.instance.organizationId ? await organizations.getById(input.instance.organizationId) : undefined);
  if (!organization && activeUser.userType === "internal_employee") {
    organization = await ensureInternalOrganization(organizations);
  }
  if (!organization) {
    return undefined;
  }
  if (activeUser.userType === "internal_employee" && organization.type === "internal") {
    if (!preferredMembership || preferredMembership.organizationId !== organization.id) {
      preferredMembership = await organizationMemberships.upsert({
        organizationId: organization.id,
        userId: activeUser.id,
        membershipType: INTERNAL_ORGANIZATION_MEMBERSHIP_TYPE,
        status: "active",
        joinedAt: new Date()
      });
      organization = preferredMembership.organization ?? organization;
    }
    if (!activeUser.primaryOrganizationId) {
      activeUser = await users.updateUserProfile({
        userId: activeUser.id,
        userType: "internal_employee",
        primaryOrganizationId: organization.id
      });
    }
  }

  return {
    currentUser: {
      id: activeUser.id,
      userType: activeUser.userType,
      role: activeUser.role,
      organizationId: organization.id,
      organizationSlug: organization.slug,
      organizationType: organization.type,
      membershipType: preferredMembership?.membershipType
    },
    displayName: trimOrUndefined(activeUser.displayName) ?? trimOrUndefined(input.robotMessage.senderNick),
    dingtalkUserId: senderStaffId,
    dingtalkUnionId
  };
}

async function resolveDingTalkBotSessionOptions(input: {
  currentUser: CurrentActor;
  instance: DingTalkBotInstance;
  workspacePath: string;
}): Promise<DingTalkBotSessionOptions> {
  const agentModeId = trimOrUndefined(input.instance.robot.agentModeId);
  if (!agentModeId) {
    throw new Error("DingTalk bot is not bound to an Agent Mode");
  }
  const agentMode = await agentModes.get(agentModeId);
  if (!agentMode || trimOrUndefined(agentMode.status) !== "active") {
    throw new Error("DingTalk bot Agent Mode does not exist or is disabled");
  }
  const runProfile = await runProfiles.get(agentMode.runProfileId);
  if (!runProfile || trimOrUndefined(runProfile.status) !== "active") {
    throw new Error("DingTalk bot Run Profile does not exist or is disabled");
  }

  const selectedModel = normalizeModel(runProfile.defaultModel || appConfig.defaultModel);
  const selectedReasoningEffort = normalizeReasoningEffortForModel(
    selectedModel,
    (runProfile.defaultReasoningEffort as ReasoningEffort | undefined) || appConfig.defaultReasoningEffort
  );
  const knowledgeSetIds = input.instance.robot.knowledgeSetIds;
  const knowledgeSetMap = new Map(
    (await knowledgeSets.listSummaries())
      .filter((item) => trimOrUndefined(item.status) === "active" && trimOrUndefined(item.sourceType) === "managed_upload")
      .map((item) => [item.id, item] as const)
  );
  const mountPaths = knowledgeSetIds.map((knowledgeSetId) => {
    const knowledgeSet = knowledgeSetMap.get(knowledgeSetId);
    if (!knowledgeSet) {
      throw new Error("DingTalk bot knowledge set does not exist or is disabled");
    }
    return knowledgeSetStorage.resolveReadableMountPath(trimOrUndefined(knowledgeSet.storageKey) ?? knowledgeSet.id);
  });
  await applyWorkspaceAgentsMdForMode(agentModeId, input.workspacePath);
  const baseCodexRunConfig = mergeAdditionalDirectoriesForBot(
    {
      sandboxMode: runProfile.sandboxMode,
      approvalPolicy: runProfile.approvalPolicy,
      networkAccessEnabled: runProfile.networkAccessEnabled,
      webSearchMode: runProfile.webSearchMode,
      mode: agentModeId
    },
    mountPaths
  );
  return {
    userId: input.currentUser.id,
    organizationId: input.currentUser.organizationId,
    model: selectedModel,
    reasoningEffort: selectedReasoningEffort,
    workspace: input.workspacePath,
    providerSnapshot: await resolveProviderSnapshot(),
    codexRunConfig: baseCodexRunConfig,
    baseCodexRunConfig
  };
}

async function ensureDingTalkBotThreadSession(input: {
  currentUser: CurrentActor;
  thread: ThreadRecord;
  instance: DingTalkBotInstance;
}): Promise<SessionRecord> {
  const workspaceRootPath = await resolveEffectiveSessionWorkspaceRootPath();
  const agentModeId = trimOrUndefined(input.instance.robot.agentModeId) ?? "default";
  const workspacePath =
    trimOrUndefined(input.thread.workspace) ||
    buildUserAgentWorkspacePath({
      rootPath: workspaceRootPath,
      actor: {
        organizationId: input.currentUser.organizationId,
        organizationSlug: input.currentUser.organizationSlug,
        userId: input.currentUser.id
      },
      modeId: agentModeId
    });
  await fs.mkdir(workspacePath, { recursive: true });
  const desired = await resolveDingTalkBotSessionOptions({
    currentUser: input.currentUser,
    instance: input.instance,
    workspacePath
  });
  const desiredCodexRunConfig = ensureThreadUploadDirsInRunConfig(desired.baseCodexRunConfig, input.thread.id, workspacePath);
  const materializedCodexHome = await materializeUserAgentCodexHomeForRunConfig({
    currentUser: input.currentUser,
    modeId: agentModeId,
    codexRunConfig: desiredCodexRunConfig
  });
  const capabilityReconciliation = await reconcileRuntimeHomeCapabilities({
    codexHome: materializedCodexHome.codexHome,
    codexRunConfig: materializedCodexHome.codexRunConfig,
    userId: input.currentUser.id
  });
  const persistedThreadCodexRunConfig = withRunConfigCodexHome(
    desired.baseCodexRunConfig,
    materializedCodexHome.codexHome
  );

  const shouldPersistThread =
    input.thread.model !== desired.model ||
    input.thread.reasoningEffort !== desired.reasoningEffort ||
    input.thread.workspace !== desired.workspace ||
    stableJson(input.thread.codexRunConfig) !== stableJson(persistedThreadCodexRunConfig);
  if (shouldPersistThread) {
    await threads.update(input.thread.id, {
      model: desired.model,
      reasoningEffort: desired.reasoningEffort,
      workspace: desired.workspace,
      codexRunConfig: persistedThreadCodexRunConfig
    });
  }

  const desiredSession: SessionOptions = {
    ...desired,
    codexRunConfig: materializedCodexHome.codexRunConfig,
    codexHome: materializedCodexHome.codexHome
  };

  const active = input.thread.sessionId ? await sessions.get(input.thread.sessionId) : undefined;
  const activeLiveThread = active
    ? liveRuntimeThreads.get(active.sessionId) ?? await restoreLiveRuntimeThread(active)
    : undefined;
  if (activeLiveThread) {
    await runtime.refreshSkills(activeLiveThread, {
      cwds: [workspacePath],
      fingerprint: capabilityReconciliation.fingerprint
    });
  }
  const hasLiveRuntime = Boolean(activeLiveThread);
  const changed =
    !active ||
    !hasLiveRuntime ||
    active.model !== desiredSession.model ||
    active.reasoningEffort !== desiredSession.reasoningEffort ||
    active.workspace !== desiredSession.workspace ||
    stableJson(active.codexRunConfig) !== stableJson(desiredSession.codexRunConfig);
  if (!changed && active) {
    return active;
  }

  // A newly-created DingTalk thread can have a Codex thread id even though no
  // durable conversation message was ever written. Resuming that id makes the
  // first real message depend on a rollout that may not exist anymore. Start a
  // fresh Codex thread for empty conversations; this also repairs threads that
  // were created during a failed first-message/session bootstrap.
  const messageRepository = await conversationRecords.getMessageRepository(input.thread.id);
  const hasPersistedConversation = messageRepository.messages.length > 0;
  const resumeCodexThreadId = hasPersistedConversation
    ? await resolveCodexThreadContinuityWithHistory({
        threadCodexThreadId: input.thread.codexThreadId,
        activeSessionCodexThreadId: active?.codexThreadId,
        loadHistoricalSessionCodexThreadId: () => latestCodexThreadIdForAgentThread(input.thread.id)
      })
    : undefined;

  await assertChatAllowsNewSession({
    currentUser: input.currentUser,
    model: desiredSession.model,
    featureType: "chat"
  });

  if (active?.sessionId) {
    await sessions.remove(active.sessionId);
    liveRuntimeThreads.delete(active.sessionId);
  }
  const startedSession = await startWithMissingCodexRolloutRecovery<SessionRecord>({
    resumeCodexThreadId,
    start: (requestedCodexThreadId) =>
      createSession(desiredSession, input.thread.id, undefined, requestedCodexThreadId),
    codexThreadId: (createdSession) => trimOrUndefined(createdSession.codexThreadId),
    persistRecoveredCodexThreadId: (replacementCodexThreadId) =>
      threads.update(input.thread.id, { codexThreadId: replacementCodexThreadId }).then(() => undefined),
    rollbackRecovered: async (createdSession) => {
      liveRuntimeThreads.delete(createdSession.sessionId);
      await sessions.remove(createdSession.sessionId);
    },
    onRecover: ({ failedCodexThreadId, error }) => {
      console.warn("DingTalk session replacing missing Codex rollout", {
        threadId: input.thread.id,
        failedCodexThreadId,
        detail: runtimeErrorDetail(error)
      });
    }
  });
  const session = startedSession.value;
  const sessionCodexThreadId = trimOrUndefined(session.codexThreadId);
  if (!startedSession.recovered && !resumeCodexThreadId && sessionCodexThreadId) {
    await threads.update(input.thread.id, { codexThreadId: sessionCodexThreadId });
  }
  assertCodexThreadContinuity({
    expectedCodexThreadId: startedSession.recovered
      ? sessionCodexThreadId
      : resumeCodexThreadId ?? sessionCodexThreadId,
    observedCodexThreadId: sessionCodexThreadId,
    scope: "DingTalk conversation"
  });
  return await persistSessionCodexThreadId(session, sessionCodexThreadId ?? "");
}

async function dingtalkMessageProcessingState(threadId: string, messageId: string): Promise<{
  userMessageExists: boolean;
  assistantReplyExists: boolean;
}> {
  const normalizedThreadId = trimOrUndefined(threadId);
  const normalizedMessageId = trimOrUndefined(messageId);
  if (!normalizedThreadId || !normalizedMessageId) {
    return {
      userMessageExists: false,
      assistantReplyExists: false
    };
  }
  const table = (db as unknown as {
    message: {
      findFirst(args: {
        where: {
          threadId: string;
          externalId?: string;
          role?: "assistant" | "user" | "system";
          OR?: Array<{ parentId: string } | { runConfig: { path: string[]; equals: string } }>;
        };
        orderBy?: { createdAt?: "asc" | "desc" };
      }): Promise<{ id: string } | null>;
    };
  }).message;
  const [userMessage, assistantReply] = await Promise.all([
    table.findFirst({
      where: { threadId: normalizedThreadId, externalId: normalizedMessageId },
      orderBy: { createdAt: "asc" }
    }),
    table.findFirst({
      // A reply that the timeline placed after a newer message keeps its question in the run config.
      where: {
        threadId: normalizedThreadId,
        role: "assistant",
        OR: [
          { parentId: normalizedMessageId },
          { runConfig: { path: [REQUESTED_PARENT_RUN_CONFIG_KEY], equals: normalizedMessageId } }
        ]
      },
      orderBy: { createdAt: "asc" }
    })
  ]);
  return {
    userMessageExists: Boolean(userMessage),
    assistantReplyExists: Boolean(assistantReply)
  };
}

async function createDingTalkBotThread(input: {
  currentUser: CurrentActor;
  instance: DingTalkBotInstance;
  externalConversationKey: string;
  title: string;
}): Promise<ThreadRecord> {
  const threadId = randomUUID().replace(/-/g, "");
  const workspaceRoot = await resolveEffectiveSessionWorkspaceRootPath();
  const agentModeId = trimOrUndefined(input.instance.robot.agentModeId) ?? "default";
  const workspacePath = buildUserAgentWorkspacePath({
    rootPath: workspaceRoot,
    actor: {
      organizationId: input.currentUser.organizationId,
      organizationSlug: input.currentUser.organizationSlug,
      userId: input.currentUser.id
    },
    modeId: agentModeId
  });
  await fs.mkdir(workspacePath, { recursive: true });
  const options = await resolveDingTalkBotSessionOptions({
    currentUser: input.currentUser,
    instance: input.instance,
    workspacePath
  });
  const desiredCodexRunConfig = ensureThreadUploadDirsInRunConfig(options.baseCodexRunConfig, threadId, workspacePath);
  const materializedCodexHome = await materializeUserAgentCodexHomeForRunConfig({
    currentUser: input.currentUser,
    modeId: agentModeId,
    codexRunConfig: desiredCodexRunConfig
  });
  const persistedThreadCodexRunConfig = withRunConfigCodexHome(
    options.baseCodexRunConfig,
    materializedCodexHome.codexHome
  );
  const thread = await threads.create({
    id: threadId,
    organizationId: input.currentUser.organizationId,
    userId: input.currentUser.id,
    title: input.title,
    externalId: dingtalkThreadExternalId(input.externalConversationKey),
    model: options.model,
    reasoningEffort: options.reasoningEffort,
    workspace: options.workspace,
    codexRunConfig: persistedThreadCodexRunConfig
  });
  const session = await createSession({
    ...options,
    codexRunConfig: materializedCodexHome.codexRunConfig,
    codexHome: materializedCodexHome.codexHome
  }, thread.id);
  await persistSessionCodexThreadId(session, session.codexThreadId ?? "");
  return (await threads.get(thread.id, input.currentUser.organizationId)) ?? thread;
}

async function upsertDingTalkBinding(input: {
  binding?: ExternalConversationBindingRecord;
  thread: ThreadRecord;
  actor: DingTalkBotActor;
  instance: DingTalkBotInstance;
  externalConversationKey: string;
  scope: "single" | "group";
  lastExternalMessageId?: string;
  messageAt: Date;
  robotMessage: DingTalkBotIncomingMessage["robotMessage"];
}): Promise<ExternalConversationBindingRecord> {
  return conversationRecords.upsertExternalConversation({
    organizationId: input.actor.currentUser.organizationId,
    integrationInstanceId: input.instance.id,
    threadId: input.thread.id,
    userId: input.actor.currentUser.id,
    channel: DINGTALK_BOT_CHANNEL,
    externalConversationKey: input.externalConversationKey,
    externalConversationId: input.robotMessage.conversationId,
    conversationType: input.scope,
    agentModeId: input.instance.robot.agentModeId,
    externalUserId: input.actor.dingtalkUserId ?? input.robotMessage.senderStaffId,
    externalUnionId: input.actor.dingtalkUnionId,
    externalUserName: input.actor.displayName ?? input.robotMessage.senderNick,
    externalGroupId: input.scope === "group" ? input.robotMessage.conversationId : null,
    externalGroupName: input.scope === "group" ? input.robotMessage.conversationId : null,
    botId: trimOrUndefined(input.robotMessage.robotCode) ?? trimOrUndefined(input.robotMessage.chatbotUserId),
    botName: input.instance.name,
    lastExternalMessageId: input.lastExternalMessageId,
    lastMessageAt: input.messageAt,
    metadata: {
      conversationTypeRaw: input.robotMessage.conversationType,
      senderCorpId: trimOrUndefined(input.robotMessage.senderCorpId),
      chatbotCorpId: trimOrUndefined(input.robotMessage.chatbotCorpId),
      integrationSlug: input.instance.slug
    }
  });
}

function reportDingTalkBotError(input: {
  incoming: DingTalkBotIncomingMessage;
  error: unknown;
  actor?: DingTalkBotActor;
  thread?: ThreadRecord;
  session?: SessionRecord;
}): void {
  const failureDetail = dingTalkErrorDetail(input.error);
  void conversationRecovery
    .recordFailure({
      recoveryKey: dingtalkBotRecoveryKey(input, failureDetail),
      organizationId: input.actor?.currentUser.organizationId ?? input.incoming.instance.organizationId,
      userId: input.actor?.currentUser.id,
      threadId: input.thread?.id,
      source: "dingtalk_bot_error",
      channel: DINGTALK_BOT_CHANNEL,
      audience: recoveryAudienceForActor(input.actor?.currentUser),
      severity: "high",
      reasonCode: "runtime_error",
      title: `钉钉机器人问答失败：${
        trimOrUndefined(input.actor?.displayName) ||
        trimOrUndefined(input.incoming.robotMessage.senderNick) ||
        input.incoming.instance.name
      }`,
      questionPreview: input.incoming.text,
      failureDetail,
      metadata: {
        integrationInstanceId: input.incoming.instance.id,
        integrationSlug: input.incoming.instance.slug,
        botName: input.incoming.instance.name,
        sessionId: input.session?.sessionId,
        externalMessageId: trimOrUndefined(input.incoming.robotMessage.msgId),
        externalConversationId: trimOrUndefined(input.incoming.robotMessage.conversationId),
        conversationType: trimOrUndefined(input.incoming.robotMessage.conversationType),
        senderStaffId: trimOrUndefined(input.incoming.robotMessage.senderStaffId),
        senderNick: trimOrUndefined(input.incoming.robotMessage.senderNick)
      }
    })
    .catch((error) => {
      console.warn("DingTalk bot recovery case record failed", {
        instanceId: input.incoming.instance.id,
        detail: error instanceof Error ? error.message : String(error)
      });
    });

  void dingtalkBotErrorNotifier
    .notify({
      instance: input.incoming.instance,
      robotMessage: input.incoming.robotMessage,
      text: input.incoming.text,
      error: input.error,
      actor: input.actor
        ? {
            id: input.actor.currentUser.id,
            organizationId: input.actor.currentUser.organizationId,
            displayName: input.actor.displayName,
            dingtalkUserId: input.actor.dingtalkUserId
          }
        : undefined,
      threadId: input.thread?.id,
      sessionId: input.session?.sessionId
    })
    .catch((error) => {
      console.warn("DingTalk bot error alert dispatch failed", {
        instanceId: input.incoming.instance.id,
        detail: error instanceof Error ? error.message : String(error)
      });
    });
}

function reportVisibleConversationFailure(input: VisibleConversationFailureInput): void {
  void visibleConversationFailureReporter.report(input).catch((error) => {
    console.warn("visible conversation failure report failed", {
      source: input.source,
      channel: input.channel,
      threadId: input.threadId,
      sessionId: input.sessionId,
      detail: error instanceof Error ? error.message : String(error)
    });
  });
}

function dingtalkBotRecoveryKey(
  input: {
    incoming: DingTalkBotIncomingMessage;
    thread?: ThreadRecord;
  },
  failureDetail: string
): string {
  return [
    "dingtalk_bot_error",
    input.incoming.instance.id,
    trimOrUndefined(input.thread?.id),
    trimOrUndefined(input.incoming.robotMessage.msgId) ??
      trimOrUndefined(input.incoming.robotMessage.conversationId) ??
      summarizeText(failureDetail, 80)
  ]
    .filter(Boolean)
    .join(":");
}

function recoveryAudienceForActor(actor?: CurrentActor): "internal" | "external" | "unknown" {
  if (!actor) return "unknown";
  return isInternalPortalActor(actor) ? "internal" : "external";
}

function dingTalkErrorDetail(error: unknown): string {
  if (error instanceof Error) return summarizeText(error.message || "DingTalk bot message failed", 500);
  if (typeof error === "string") return summarizeText(error || "DingTalk bot message failed", 500);
  return "DingTalk bot message failed";
}

async function handleDingTalkBotMessage(input: DingTalkBotIncomingMessage): Promise<DingTalkBotHandleResult> {
  const agentModeId = trimOrUndefined(input.instance.robot.agentModeId);
  if (!agentModeId) {
    reportDingTalkBotError({
      incoming: input,
      error: new Error("DingTalk bot is not bound to an Agent Mode")
    });
    return { status: "failed", replyText: input.instance.robot.errorMessage, detail: "missing agentModeId" };
  }
  const actor = await resolveDingTalkBotActor(input);
  if (!actor) {
    return {
      status: "ignored",
      replyText: input.instance.robot.unauthorizedMessage,
      detail: "DingTalk user is not mapped to an active Agent Studio user"
    };
  }

  const scope = dingtalkConversationScope(input.robotMessage.conversationType);
  const messageAt = dingtalkMessageCreatedAt(input.robotMessage.createAt);
  const externalConversationKey = dingtalkConversationKey({
    instanceId: input.instance.id,
    conversationType: input.robotMessage.conversationType,
    conversationId: input.robotMessage.conversationId,
    agentModeId
  });
  let binding = await conversationRecords.getExternalConversationBinding(externalConversationKey);
  let thread = binding ? await threads.get(binding.threadId, actor.currentUser.organizationId) : undefined;

  const title = dingtalkConversationTitle({
    scope,
    senderNick: input.robotMessage.senderNick,
    conversationId: input.robotMessage.conversationId
  });

  if (isDingTalkResetCommand(input.text, input.instance.robot)) {
    thread = await createDingTalkBotThread({
      currentUser: actor.currentUser,
      instance: input.instance,
      externalConversationKey,
      title
    });
    await upsertDingTalkBinding({
      binding,
      thread,
      actor,
      instance: input.instance,
      externalConversationKey,
      scope,
      lastExternalMessageId: input.robotMessage.msgId,
      messageAt,
      robotMessage: input.robotMessage
    });
    return {
      status: "replied",
      replyText: input.instance.robot.resetConfirmationMessage
    };
  }

  if (!thread) {
    thread = await createDingTalkBotThread({
      currentUser: actor.currentUser,
      instance: input.instance,
      externalConversationKey,
      title
    });
    binding = await upsertDingTalkBinding({
      binding,
      thread,
      actor,
      instance: input.instance,
      externalConversationKey,
      scope,
      messageAt,
      robotMessage: input.robotMessage
    });
  }

  const drainReason = await getDeploymentDrainReason();
  if (drainReason) {
    return {
      status: "failed",
      replyText: drainReason,
      detail: "deployment drain is active"
    };
  }

  const messageProcessingState = await dingtalkMessageProcessingState(thread.id, input.robotMessage.msgId);
  if (messageProcessingState.assistantReplyExists) {
    return {
      status: "ignored",
      detail: "duplicate DingTalk message already has an assistant reply"
    };
  }

  const session = await ensureDingTalkBotThreadSession({
    currentUser: actor.currentUser,
    thread,
    instance: input.instance
  });
  let liveThread = liveRuntimeThreads.get(session.sessionId);
  if (!liveThread) {
    liveThread = await restoreLiveRuntimeThread(session);
  }
  if (!liveThread) {
    throw new Error("DingTalk bot runtime session is not available");
  }

  let streamingCardReply: DingTalkBotStreamingCardReply | undefined;
  if (input.instance.robot.replyMode === "ai_card_stream" && input.instance.robot.streamingCardTemplateId) {
    try {
      streamingCardReply = await input.reply.createStreamingCard({
        initialData: {
          question: input.text,
          senderNick: trimOrUndefined(input.robotMessage.senderNick) ?? "",
          conversationType: scope
        }
      });
    } catch (error) {
      console.warn("DingTalk AI card reply creation failed; falling back to markdown reply", {
        instanceId: input.instance.id,
        msgId: input.robotMessage.msgId,
        detail: error instanceof Error ? error.message : String(error)
      });
    }
  }

  if (!messageProcessingState.userMessageExists) {
    const userMessage = dingtalkMessage({
      id: input.robotMessage.msgId,
      role: "user",
      text: input.text,
      createdAt: messageAt,
      metadata: {
        channel: DINGTALK_BOT_CHANNEL,
        conversationType: scope,
        senderNick: input.robotMessage.senderNick,
        senderStaffId: input.robotMessage.senderStaffId,
        integrationInstanceId: input.instance.id,
        externalConversationKey
      }
    });
    const dingtalkParentId = await resolveExistingConversationParentId(thread.id, thread.headId);
    await conversationRecords.appendMessage({
      threadId: thread.id,
      parentId: dingtalkParentId,
      message: userMessage,
      runConfig: {
        channel: DINGTALK_BOT_CHANNEL,
        integrationInstanceId: input.instance.id,
        externalConversationKey,
        conversationType: scope
      }
    });
  }
  const dingtalkRunId = `dingtalk:${input.instance.id}:${input.robotMessage.msgId}`;
  const dingtalkAcceptedAt = new Date().toISOString();
  const dingtalkClaim = await conversationRecords.claimTurnDelivery({
    threadId: thread.id,
    userMessageId: input.robotMessage.msgId,
    runId: dingtalkRunId,
    channel: DINGTALK_BOT_CHANNEL,
    acceptedAt: dingtalkAcceptedAt
  });
  if (dingtalkClaim.outcome === "superseded") {
    throw new Error("DingTalk run was superseded before runtime execution");
  }

  let currentSession = session;
  let streamedAnswerPreview = "";
  const runtimePrompt = dingtalkRuntimePrompt({
    text: input.text,
    scope,
    senderNick: input.robotMessage.senderNick,
    senderStaffId: input.robotMessage.senderStaffId,
    conversationId: input.robotMessage.conversationId
  });

  let answerText = "";
  let streamingCardFinalized = false;
  const streamingCardAgentMessagePhaseById = new Map<string, string>();
  try {
    const turnResult = await runCodexChannelTurn({
      channel: "dingtalk",
      prompt: runtimePrompt,
      memoryChannel: DINGTALK_BOT_CHANNEL,
      currentUser: actor.currentUser,
      thread,
      session: currentSession,
      liveThread,
      memoryPrompt: input.text,
      memoryMetadata: {
        integrationInstanceId: input.instance.id,
        externalConversationKey,
        conversationType: scope
      },
      usageSource: DINGTALK_BOT_CHANNEL,
      usageMetadata: {
        integrationInstanceId: input.instance.id,
        integrationSlug: input.instance.slug,
        agentModeId,
        conversationType: scope,
        externalConversationKey,
        externalConversationId: input.robotMessage.conversationId,
        externalMessageId: input.robotMessage.msgId
      },
      departmentIdSnapshot: async () =>
        trimOrUndefined(actor.currentUser.organizationType) === "internal"
          ? await departmentMemberships.getPreferredDepartmentIdForUser(actor.currentUser.id)
          : undefined,
      emptyAnswerText: "已完成处理，但没有生成可发送的文本回复。",
      locale: "zh",
      artifactScanStartedAt: new Date(Date.now() - 2000),
      logLabel: "DingTalk bot",
      onEvent({ event }) {
        if (streamingCardReply) {
          const nextPreview = appendRuntimeAnswerPreview(streamedAnswerPreview, event, streamingCardAgentMessagePhaseById);
          if (nextPreview !== streamedAnswerPreview) {
            streamedAnswerPreview = nextPreview;
            void streamingCardReply.update(streamedAnswerPreview);
          }
        }
      },
      async onDone({ answerText: output, artifactContentPart, finalizedProcess }) {
        answerText = output;
        if (streamingCardReply) {
          await streamingCardReply.finish(answerText);
          streamingCardFinalized = true;
        }
        const processContentParts = finalizedProcess.contentParts;
        await conversationRecords.finalizeTurnDelivery({
          threadId: thread.id,
          userMessageId: input.robotMessage.msgId,
          runId: dingtalkRunId,
          channel: DINGTALK_BOT_CHANNEL,
          acceptedAt: dingtalkAcceptedAt,
          status: "completed",
          assistant: {
            parentId: input.robotMessage.msgId,
            message: dingtalkMessage({
              id: `dingtalk-assistant-${createHash("sha256").update(dingtalkRunId).digest("hex").slice(0, 24)}`,
              role: "assistant",
              text: answerText,
              contentParts: artifactContentPart ? [...processContentParts, artifactContentPart] : processContentParts,
              metadata: {
                channel: DINGTALK_BOT_CHANNEL,
                integrationInstanceId: input.instance.id,
                externalConversationKey,
                conversationType: scope,
                runId: dingtalkRunId
              }
            }),
            runConfig: {
              channel: DINGTALK_BOT_CHANNEL,
              integrationInstanceId: input.instance.id,
              externalConversationKey,
              conversationType: scope,
              runId: dingtalkRunId
            }
          }
        });
      },
      onRetry() {
        if (streamingCardReply) {
          void streamingCardReply.update("正在重建运行环境并重试本轮请求。");
        }
      },
      onUpstreamRetry({ attempt, maxAttempts, delayMs }) {
        if (streamingCardReply) {
          void streamingCardReply.update(`模型服务繁忙，${Math.round(delayMs / 1000)} 秒后自动重试（第 ${attempt}/${maxAttempts} 次）。`);
        }
      },
      onTelemetryError(error) {
        const detail = error instanceof Error ? error.message : String(error);
        console.warn("DingTalk bot usage telemetry ingestion failed", {
          threadId: thread.id,
          detail
        });
      }
    });
    currentSession = turnResult.session;
    liveThread = turnResult.liveThread;
  } catch (error) {
    if (streamingCardReply) {
      await streamingCardReply.fail(input.instance.robot.errorMessage || "这条消息处理失败，请稍后重试。").catch(() => undefined);
    }
    reportDingTalkBotError({
      incoming: input,
      error,
      actor,
      thread,
      session: currentSession
    });
    throw error;
  }

  await conversationRecords.touchExternalConversation({
    externalConversationKey,
    lastExternalMessageId: input.robotMessage.msgId,
    lastMessageAt: messageAt,
    metadata: {
      conversationTypeRaw: input.robotMessage.conversationType,
      senderCorpId: trimOrUndefined(input.robotMessage.senderCorpId),
      chatbotCorpId: trimOrUndefined(input.robotMessage.chatbotCorpId),
      integrationSlug: input.instance.slug
    }
  });

  return {
    status: "replied",
    replyText: streamingCardFinalized ? undefined : answerText
  };
}

function summarizeText(text: string, limit = 120): string {
  const value = text.trim();
  if (!value) return "";
  if (value.length <= limit) return value;
  if (limit <= 3) return value.slice(0, limit);
  return `${value.slice(0, limit - 3)}...`;
}

function storedMessageId(message: unknown): string | undefined {
  const obj = asRecord(message);
  const id = typeof obj?.id === "string" ? obj.id.trim() : "";
  return id || undefined;
}

function storedMessageRole(message: unknown): string {
  const obj = asRecord(message);
  return typeof obj?.role === "string" ? obj.role.trim() : "";
}

function storedPortalRunId(message: unknown, runConfig?: Record<string, unknown>): string | undefined {
  const metadata = asRecord(asRecord(message)?.metadata);
  const custom = asRecord(metadata?.custom);
  return trimOrUndefined(runConfig?.runId as string | undefined) ??
    trimOrUndefined(runConfig?.run_id as string | undefined) ??
    trimOrUndefined(custom?.runId as string | undefined) ??
    trimOrUndefined(custom?.run_id as string | undefined);
}

function withStoredMessageId(message: unknown, id: string): unknown {
  const obj = asRecord(message);
  if (!obj) return message;
  return {
    ...obj,
    id
  };
}

async function normalizePortalAssistantMessageAppend(input: {
  threadId: string;
  parentId?: string | null;
  message: unknown;
  runConfig?: Record<string, unknown>;
}): Promise<unknown> {
  if (storedMessageRole(input.message) !== "assistant") return input.message;
  const parentId = trimOrUndefined(input.parentId ?? undefined);
  const channel = trimOrUndefined(input.runConfig?.channel as string | undefined);
  if (channel && channel !== "portal") return input.message;
  const repository = await conversationRecords.getMessageRepository(input.threadId);
  assertPortalAssistantHasUserParent({
    role: "assistant",
    parentId,
    existingMessages: repository.messages.map((item) => ({
      id: storedMessageId(item.message),
      role: storedMessageRole(item.message),
      parentId: item.parentId
    }))
  });
  const existingAssistant = repository.messages.find((item) => {
    return replyToMessageId(item) === parentId && storedMessageRole(item.message) === "assistant";
  });
  const existingId = existingAssistant ? storedMessageId(existingAssistant.message) : undefined;
  if (!existingId || !existingAssistant) return input.message;
  const incomingRunId = storedPortalRunId(input.message, input.runConfig);
  const existingRunId = storedPortalRunId(existingAssistant.message, existingAssistant.runConfig);
  if (incomingRunId && incomingRunId !== existingRunId) return input.message;
  return preserveCompletedPortalAssistantMessage({
    existing: existingAssistant.message,
    incoming: withStoredMessageId(input.message, existingId)
  });
}

function portalAssistantMessage(input: {
  id: string;
  answerText: string;
  sessionId: string;
  runId: string;
  contentParts?: Record<string, unknown>[];
}) {
  return {
    id: input.id,
    role: "assistant",
    content: orderAssistantContentParts([
      ...(input.contentParts ?? []),
      {
        type: "text",
        text: input.answerText
      }
    ]),
    status: {
      type: "complete",
      reason: "stop"
    },
    createdAt: new Date().toISOString(),
    metadata: {
      unstable_state: {},
      unstable_annotations: [],
      unstable_data: [],
      steps: [],
      custom: {
        channel: "portal",
        sessionId: input.sessionId,
        runId: input.runId,
        serverPersisted: true
      }
    }
  };
}

function portalUserMessage(input: {
  id: string;
  message: unknown;
  displayText: string;
  sessionId?: string;
  /** Re-saving a stored message keeps its time; a new message gets the server's time (device clocks drift). */
  keepCreatedAt?: boolean;
}) {
  const payload = asRecord(input.message);
  const now = new Date().toISOString();
  const baseMetadata = asRecord(payload?.metadata) ?? {};
  const customMetadata = asRecord(baseMetadata.custom) ?? {};
  if (payload?.role === "user") {
    return {
      ...payload,
      id: input.id,
      role: "user",
      createdAt: input.keepCreatedAt && typeof payload.createdAt === "string" ? payload.createdAt : now,
      status: {
        type: "in_progress",
        at: now
      },
      metadata: {
        ...baseMetadata,
        custom: {
          ...customMetadata,
          channel: "portal",
          sessionId: input.sessionId,
          serverPersisted: true
        }
      }
    };
  }
  return {
    id: input.id,
    role: "user",
    content: [
      {
        type: "text",
        text: input.displayText
      }
    ],
    attachments: [],
    createdAt: now,
    status: {
      type: "in_progress",
      at: now
    },
    metadata: {
      custom: {
        channel: "portal",
        sessionId: input.sessionId,
        serverPersisted: true
      }
    }
  };
}

function findStoredMessageById(
  repository: {
    messages: Array<{
      message: unknown;
      parentId?: string | null;
      runConfig?: Record<string, unknown>;
    }>;
  },
  messageId?: string
): {
  message: unknown;
  parentId?: string | null;
  runConfig?: Record<string, unknown>;
} | undefined {
  const normalizedId = trimOrUndefined(messageId);
  if (!normalizedId) return undefined;
  return repository.messages.find((item) => storedMessageId(item.message) === normalizedId);
}

/** The delivery recorded on the user message when it belongs to this run. */
async function portalTurnDeliveryForRun(threadId: string, userMessageId: string, runId: string) {
  const repository = await conversationRecords.getMessageRepository(threadId);
  const delivery = storedTurnDelivery(findStoredMessageById(repository, userMessageId)?.runConfig);
  return delivery?.runId === runId ? delivery : undefined;
}

async function ensurePortalStreamUserMessage(input: {
  threadId: string;
  userMessageId?: string;
  parentId?: string | null;
  userMessage?: unknown;
  displayText: string;
  /** Unknown while a single-request send saves the message before starting its session. */
  sessionId?: string;
}): Promise<string> {
  const requestedUserMessageId = trimOrUndefined(input.userMessageId);
  const payloadId = storedMessageId(input.userMessage);
  const userMessageId =
    requestedUserMessageId ??
    payloadId ??
    `portal-user-${createHash("sha256")
      .update(`${input.threadId}:${input.sessionId}:${input.displayText}`)
      .digest("hex")
      .slice(0, 24)}`;
  const displayText = trimOrUndefined(input.displayText) ?? "User message";

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const repository = await conversationRecords.getMessageRepository(input.threadId);
      const existingUserMessage = findStoredMessageById(repository, userMessageId);
      if (existingUserMessage) {
        if (storedMessageRole(existingUserMessage.message) !== "user") {
          throw new Error("Existing portal message id is not a user message");
        }
        await conversationRecords.appendMessage({
          threadId: input.threadId,
          parentId: existingUserMessage.parentId ?? null,
          message: portalUserMessage({
            id: userMessageId,
            message: existingUserMessage.message,
            displayText,
            sessionId: input.sessionId,
            keepCreatedAt: true
          }),
          runConfig: {
            ...(existingUserMessage.runConfig ?? {}),
            channel: "portal",
            sessionId: input.sessionId,
            serverPersisted: true,
            pendingUserMessage: false
          }
        });
        return userMessageId;
      }

      const requestedParentId = trimOrUndefined(input.parentId ?? undefined);
      const requestedParent = findStoredMessageById(repository, requestedParentId);
      const repositoryHeadId = trimOrUndefined(repository.headId ?? undefined);
      const repositoryHead = findStoredMessageById(repository, repositoryHeadId);
      const parentId = requestedParent ? requestedParentId ?? null : repositoryHead ? repositoryHeadId ?? null : null;
      const message = portalUserMessage({
        id: userMessageId,
        message: input.userMessage,
        displayText,
        sessionId: input.sessionId
      });

      await conversationRecords.appendMessage({
        threadId: input.threadId,
        parentId,
        message,
        runConfig: { channel: "portal", sessionId: input.sessionId, serverPersisted: true }
      });
      return userMessageId;
    } catch (error) {
      if (attempt >= 3) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 250));
    }
  }
  return userMessageId;
}

function safePortalPartialSnapshot(
  snapshot: (() => PortalPartialAssistantSnapshot) | undefined
): PortalPartialAssistantSnapshot | undefined {
  if (!snapshot) return undefined;
  try {
    return snapshot();
  } catch (error) {
    console.warn("portal chat failed to snapshot partial answer", {
      detail: error instanceof Error ? error.message : String(error)
    });
    return undefined;
  }
}

async function appendPortalStoppedAssistant(input: {
  threadId: string;
  userMessageId: string;
  sessionId: string;
  runId: string;
  assistantMessageId?: string;
  reason: string;
  acceptedAt?: string;
  partial?: PortalPartialAssistantSnapshot;
}): Promise<boolean> {
  const assistantId = trimOrUndefined(input.assistantMessageId) ??
    `portal-assistant-cancelled-${createHash("sha256")
      .update(`${input.threadId}:${input.userMessageId}:${input.runId}`)
      .digest("hex")
      .slice(0, 24)}`;
  const result = await conversationRecords.finalizeTurnDelivery({
    threadId: input.threadId,
    userMessageId: input.userMessageId,
    runId: input.runId,
    channel: "portal",
    acceptedAt: input.acceptedAt,
    status: "stopped",
    assistant: {
      parentId: input.userMessageId,
      message: portalStoppedAssistantMessage({
        id: assistantId,
        sessionId: input.sessionId,
        runId: input.runId,
        reason: input.reason,
        partial: input.partial
      }),
      runConfig: {
        channel: "portal",
        sessionId: input.sessionId,
        runId: input.runId,
        serverPersisted: true,
        stopped: true
      }
    }
  });
  return result.outcome !== "superseded";
}

async function appendPortalFailedAssistant(input: {
  threadId: string;
  userMessageId: string;
  sessionId: string;
  runId: string;
  assistantMessageId?: string;
  presentation: PortalFailurePresentation;
  autoRecoveryAttempted?: boolean;
  acceptedAt?: string;
  partial?: PortalPartialAssistantSnapshot;
}): Promise<boolean> {
  const assistantId = trimOrUndefined(input.assistantMessageId) ??
    `portal-assistant-failed-${createHash("sha256")
      .update(`${input.threadId}:${input.userMessageId}:${input.runId}`)
      .digest("hex")
      .slice(0, 24)}`;
  const result = await conversationRecords.finalizeTurnDelivery({
    threadId: input.threadId,
    userMessageId: input.userMessageId,
    runId: input.runId,
    channel: "portal",
    acceptedAt: input.acceptedAt,
    status: "failed",
    assistant: {
      parentId: input.userMessageId,
      message: portalFailedAssistantMessage({
        id: assistantId,
        sessionId: input.sessionId,
        runId: input.runId,
        presentation: input.presentation,
        autoRecoveryAttempted: input.autoRecoveryAttempted,
        partial: input.partial
      }),
      runConfig: {
        channel: "portal",
        sessionId: input.sessionId,
        runId: input.runId,
        serverPersisted: true,
        failed: true,
        autoRecoveryAttempted: input.autoRecoveryAttempted === true
      }
    }
  });
  return result.outcome !== "superseded";
}

async function appendPortalPreflightFailedAssistant(input: {
  threadId: string;
  userMessageId: string;
  runId: string;
  assistantMessageId?: string;
  presentation: PortalFailurePresentation;
  acceptedAt?: string;
}): Promise<boolean> {
  const assistantId = trimOrUndefined(input.assistantMessageId) ??
    `portal-assistant-preflight-failed-${createHash("sha256")
      .update(`${input.threadId}:${input.userMessageId}:${input.runId}`)
      .digest("hex")
      .slice(0, 24)}`;
  const result = await conversationRecords.finalizeTurnDelivery({
    threadId: input.threadId,
    userMessageId: input.userMessageId,
    runId: input.runId,
    channel: "portal",
    acceptedAt: input.acceptedAt,
    status: "failed",
    assistant: {
      parentId: input.userMessageId,
      message: portalFailedAssistantMessage({
        id: assistantId,
        runId: input.runId,
        presentation: input.presentation
      }),
      runConfig: {
        channel: "portal",
        runId: input.runId,
        serverPersisted: true,
        failed: true,
        preflightFailed: true,
        errorCode: input.presentation.code,
        reasonCode: input.presentation.reasonCode
      }
    }
  });
  return result.outcome !== "superseded";
}

async function persistPortalAssistantMessageWithRetry(input: {
  threadId: string;
  userMessageId: string;
  sessionId: string;
  runId: string;
  assistantMessageId?: string;
  answerText: string;
  contentParts?: Record<string, unknown>[];
  acceptedAt?: string;
}): Promise<boolean> {
  const answerText = trimOrUndefined(input.answerText);
  if (!answerText) return false;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const assistantId = trimOrUndefined(input.assistantMessageId) ??
        `portal-assistant-${createHash("sha256")
          .update(`${input.threadId}:${input.userMessageId}:${input.runId}`)
          .digest("hex")
          .slice(0, 24)}`;
      const message = portalAssistantMessage({
        id: assistantId,
        answerText,
        sessionId: input.sessionId,
        runId: input.runId,
        contentParts: input.contentParts
      });
      const normalizedMessage = await normalizePortalAssistantMessageAppend({
        threadId: input.threadId,
        parentId: input.userMessageId,
        message,
        runConfig: { channel: "portal", sessionId: input.sessionId, runId: input.runId, serverPersisted: true }
      });
      const result = await conversationRecords.finalizeTurnDelivery({
        threadId: input.threadId,
        userMessageId: input.userMessageId,
        runId: input.runId,
        channel: "portal",
        acceptedAt: input.acceptedAt,
        status: "completed",
        assistant: {
          parentId: input.userMessageId,
          message: normalizedMessage,
          runConfig: {
            channel: "portal",
            sessionId: input.sessionId,
            runId: input.runId,
            serverPersisted: true
          }
        }
      });
      if (result.outcome === "superseded") {
        console.info("portal assistant persistence skipped for superseded run", {
          threadId: input.threadId,
          userMessageId: input.userMessageId,
          runId: input.runId,
          latestRunId: result.latestRunId
        });
        return false;
      }
      return true;
    } catch (error) {
      if (attempt >= 3) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 250));
    }
  }
  return false;
}

function decodeHeaderMaybeUri(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  try {
    return decodeURIComponent(trimmed);
  } catch {
    return trimmed;
  }
}

function sanitizeUploadFilename(value: string): string {
  const raw = decodeHeaderMaybeUri(value);
  const base = path.basename(raw).trim();
  const normalized = base
    .replace(/[/\\]/g, "_")
    .replace(/[\x00-\x1f\x7f]+/g, "_")
    .replace(/\s+/g, " ")
    .trim();
  const safe = normalized || "upload.bin";
  if (safe.length <= 160) return safe;
  const ext = path.extname(safe);
  const name = ext ? safe.slice(0, -ext.length) : safe;
  return `${name.slice(0, 140)}${ext.slice(0, 20)}`;
}

function normalizeMimeType(value: string): string {
  const decoded = decodeHeaderMaybeUri(value).trim().toLowerCase();
  if (!decoded) return "application/octet-stream";
  if (/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(decoded)) return decoded;
  return "application/octet-stream";
}

function createUploadAttachmentId(): string {
  return randomUUID().replace(/-/g, "").slice(0, 12);
}

function normalizeRelativePath(value: string): string {
  return value.split(path.sep).join("/");
}

function attachmentIdFromRelativePath(value: string): string {
  const normalized = normalizeRelativePath(value).replace(/^\/+/, "");
  const fileName = path.posix.basename(normalized);
  const match = fileName.match(/^\d+-([a-f0-9]{12})-/i);
  return match?.[1]?.toLowerCase() ?? "";
}

function uploadDisplayNameFromStoredPath(filePath: string): string {
  const fileName = path.basename(filePath);
  const match = fileName.match(/^\d+-[a-f0-9]{12}-(.+)$/i);
  return sanitizeUploadFilename(match?.[1] || fileName);
}

function isPathInside(parentDir: string, candidatePath: string): boolean {
  const normalizedParent = path.resolve(parentDir);
  const normalizedCandidate = path.resolve(candidatePath);
  return normalizedCandidate === normalizedParent || normalizedCandidate.startsWith(`${normalizedParent}${path.sep}`);
}

function resolveThreadFileAbsolutePath(input: {
  workspacePath: string;
  uploadDir: string;
  relativePath?: string;
  filePath?: string;
}): string {
  const normalizedWorkspacePath = path.resolve(input.workspacePath);
  const normalizedUploadDir = path.resolve(input.uploadDir);
  const normalizedRelative = trimOrUndefined(input.relativePath);
  if (normalizedRelative) {
    const normalizedPosixRelative = normalizeRelativePath(normalizedRelative).replace(/^\/+/, "");
    const relativeSegments = normalizedPosixRelative
      .split("/")
      .map((segment) => segment.trim())
      .filter(Boolean);
    if (relativeSegments.length === 0) {
      throw new Error("Invalid relative_path");
    }
    const candidate = path.resolve(normalizedUploadDir, ...relativeSegments);
    if (!isPathInside(normalizedUploadDir, candidate)) {
      throw new Error("Attachment path is outside the allowed directory");
    }
    return candidate;
  }

  const normalizedFilePath = trimOrUndefined(input.filePath);
  if (!normalizedFilePath) {
    throw new Error("Either relative_path or path is required");
  }

  const candidate = path.isAbsolute(normalizedFilePath)
    ? path.resolve(normalizedFilePath)
    : path.resolve(normalizedWorkspacePath, normalizedFilePath);
  if (!isPathInside(normalizedWorkspacePath, candidate)) {
    throw new Error("File path is outside the thread workspace");
  }
  return candidate;
}

async function resolveExistingThreadFileAbsolutePath(input: {
  workspacePath: string;
  threadId: string;
  relativePath?: string;
  filePath?: string;
}): Promise<string> {
  await restoreThreadOffloadedFiles(input.workspacePath);
  if (!trimOrUndefined(input.relativePath)) {
    return resolveLinkedThreadFileAbsolutePath(input.workspacePath, input.filePath, (filePath) =>
      resolveThreadFileAbsolutePath({
        workspacePath: input.workspacePath,
        uploadDir: getThreadWorkspaceUploadDir(input.workspacePath, input.threadId),
        filePath
      })
    );
  }

  let firstCandidate: string | undefined;
  for (const uploadDir of getThreadWorkspaceUploadDirs(input.workspacePath, input.threadId)) {
    const candidate = resolveThreadFileAbsolutePath({
      workspacePath: input.workspacePath,
      uploadDir,
      relativePath: input.relativePath
    });
    firstCandidate ??= candidate;
    const stat = await fs.stat(candidate).catch(() => null);
    if (stat?.isFile()) {
      return candidate;
    }
  }
  return firstCandidate ?? resolveThreadFileAbsolutePath({
    workspacePath: input.workspacePath,
    uploadDir: getThreadWorkspaceUploadDir(input.workspacePath, input.threadId),
    relativePath: input.relativePath
  });
}

const ARTIFACT_TEXT_SCAN_EXTENSIONS = new Set([
  ".txt",
  ".md",
  ".markdown",
  ".csv",
  ".tsv",
  ".json",
  ".jsonl",
  ".yaml",
  ".yml",
  ".xml",
  ".html",
  ".htm",
  ".js",
  ".jsx",
  ".ts",
  ".tsx",
  ".css",
  ".scss",
  ".py",
  ".sh",
  ".log",
  ".sql",
  ".env"
]);

const ARTIFACT_MIME_BY_EXTENSION: Record<string, string> = {
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".markdown": "text/markdown",
  ".csv": "text/csv",
  ".tsv": "text/tab-separated-values",
  ".json": "application/json",
  ".yaml": "application/yaml",
  ".yml": "application/yaml",
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".zip": "application/zip",
  ".mp4": "video/mp4",
  ".srt": "application/x-subrip",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp"
};

function normalizeArtifactRelativePath(value: string): string {
  return normalizeRelativePath(value).replace(/^\/+/, "").trim();
}

function resolveWorkspaceFilePath(input: { workspacePath: string; filePath: string }): { absolutePath: string; relativePath: string } {
  const workspacePath = path.resolve(input.workspacePath);
  const requestedPath = trimOrUndefined(input.filePath);
  if (!requestedPath) {
    throw new Error("File path is required");
  }
  const absolutePath = path.isAbsolute(requestedPath)
    ? path.resolve(requestedPath)
    : path.resolve(workspacePath, requestedPath);
  if (!isPathInside(workspacePath, absolutePath)) {
    throw new Error("File path is outside the thread workspace");
  }
  const relativePath = normalizeArtifactRelativePath(path.relative(workspacePath, absolutePath));
  if (!relativePath) {
    throw new Error("File path is not a file inside the thread workspace");
  }
  return { absolutePath, relativePath };
}

function extensionForArtifact(fileNameOrPath: string): string {
  return path.extname(fileNameOrPath).trim().toLowerCase();
}

function mimeTypeForArtifactPath(fileNameOrPath: string): string {
  return ARTIFACT_MIME_BY_EXTENSION[extensionForArtifact(fileNameOrPath)] ?? "application/octet-stream";
}

function artifactOut(artifact: ThreadArtifactRecord) {
  return {
    id: artifact.id,
    source: artifact.source,
    relative_path: artifact.relativePath,
    display_name: artifact.displayName,
    mime_type: artifact.mimeType ?? null,
    size_bytes: artifact.sizeBytes ?? null,
    checksum: artifact.checksum ?? null,
    preview_status: artifact.previewStatus,
    download_status: artifact.downloadStatus,
    blocked_reason: artifact.blockedReason ?? null,
    workspace_file_id: artifact.workspaceFileId ?? null,
    workspace_file_version_id: artifact.workspaceFileVersionId ?? null,
    expires_at: artifact.expiresAt ?? null,
    created_at: artifact.createdAt,
    updated_at: artifact.updatedAt
  };
}

function artifactPolicyOut(policy: ResolvedArtifactAccessPolicy) {
  return {
    enabled: policy.enabled,
    preview_enabled: policy.previewEnabled,
    download_enabled: policy.downloadEnabled,
    auto_register_generated_files: policy.autoRegisterGeneratedFiles,
    max_file_bytes: policy.maxFileBytes,
    retention_days: policy.retentionDays,
    allowed_extensions: policy.allowedExtensions
  };
}

function artifactContentPartForArtifacts(
  artifacts: ThreadArtifactRecord[],
  policy: ResolvedArtifactAccessPolicy,
  at = new Date()
): Record<string, unknown> | undefined {
  const changes: Record<string, unknown>[] = [];
  for (const artifact of artifacts) {
    const filePath = normalizeArtifactRelativePath(artifact.relativePath);
    if (!filePath) continue;
    const canPreview = policy.previewEnabled && artifact.previewStatus === "ready";
    const canDownload = policy.downloadEnabled && artifact.downloadStatus === "ready";
    if (!canPreview && !canDownload) continue;
    const change: Record<string, unknown> = {
      path: filePath,
      kind: "ready",
      artifact_id: artifact.id,
      workspace_file_id: artifact.workspaceFileId ?? null,
      workspace_file_version_id: artifact.workspaceFileVersionId ?? null,
      preview_status: artifact.previewStatus,
      download_status: artifact.downloadStatus,
      can_preview: canPreview,
      can_download: canDownload
    };
    if (artifact.blockedReason) change.blocked_reason = artifact.blockedReason;
    changes.push(change);
  }
  if (changes.length === 0) return undefined;
  return {
    type: "data",
    name: "codex_file_change",
    data: {
      at: at.toISOString(),
      artifact_only: true,
      changes
    }
  };
}

function artifactActorFromCurrentActor(actor: CurrentActor, departmentIds: string[] = []): ArtifactAccessActor {
  return {
    id: actor.id,
    userType: actor.userType,
    role: actor.role,
    organizationId: actor.organizationId,
    membershipType: actor.membershipType,
    departmentIds
  };
}

async function resolveArtifactPolicyForActor(actor: CurrentActor): Promise<ResolvedArtifactAccessPolicy> {
  const [publishedSettings, departmentIds] = await Promise.all([
    systemSettings.getCurrentPublished(),
    listDepartmentIdsForActor(actor)
  ]);
  return resolveArtifactAccessPolicy(
    publishedSettings?.payload.artifactAccess ?? createDefaultSystemSettingsPayload().artifactAccess,
    artifactActorFromCurrentActor(actor, departmentIds)
  );
}

function shouldSkipArtifactChange(change: RuntimeFileChange): boolean {
  const kind = change.kind.trim().toLowerCase();
  return kind === "delete" || kind === "deleted" || kind === "remove" || kind === "removed";
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + Math.max(1, Math.floor(days)));
  return next;
}

function detectBlockedArtifactPath(relativePath: string, policy: ResolvedArtifactAccessPolicy): string | undefined {
  const normalized = normalizeArtifactRelativePath(relativePath);
  const segments = normalized.split("/").filter(Boolean);
  if (segments.length === 0) return "File path is empty";
  if (policy.blockUserUploadDirectory && segments[0] === ".uploads") {
    return "User-uploaded source files are not published as downloadable artifacts";
  }
  if (policy.blockHiddenPaths && segments.some((segment) => segment.startsWith("."))) {
    return "Hidden paths are blocked by artifact policy";
  }
  const extension = extensionForArtifact(normalized);
  if (!policy.allowedExtensions.includes("*") && (!extension || !policy.allowedExtensions.includes(extension))) {
    return "File type is not allowed by artifact policy";
  }
  return undefined;
}

type ArtifactFileInspection = {
  missing: boolean;
  updating: boolean;
  sizeBytes?: number;
  modifiedAt?: Date;
  fileBuffer?: Buffer;
  checksum?: string;
  blockedReason?: string;
};

async function inspectArtifactFileForPolicy(input: {
  absolutePath: string;
  relativePath: string;
  policy: ResolvedArtifactAccessPolicy;
  approvedChecksum?: string;
}): Promise<ArtifactFileInspection> {
  const statBefore = await fs.stat(input.absolutePath).catch(() => null);
  if (!statBefore || !statBefore.isFile()) {
    return { missing: true, updating: false };
  }

  let blockedReason =
    detectBlockedArtifactPath(input.relativePath, input.policy) ||
    (statBefore.size > input.policy.maxFileBytes ? "File is larger than the artifact size limit" : undefined);
  let fileBuffer: Buffer | undefined;
  let checksum: string | undefined;
  if (!blockedReason || input.policy.blockKnowledgeSetCopies) {
    fileBuffer = await fs.readFile(input.absolutePath).catch(() => undefined);
    if (!fileBuffer) return { missing: true, updating: false };
    const statAfter = await fs.stat(input.absolutePath).catch(() => null);
    if (
      !statAfter ||
      !statAfter.isFile() ||
      statAfter.size !== statBefore.size ||
      statAfter.mtimeMs !== statBefore.mtimeMs
    ) {
      return { missing: false, updating: true };
    }
    checksum = createHash("sha256").update(fileBuffer).digest("hex");
  }

  const contentAlreadyApproved = Boolean(checksum && checksum === trimOrUndefined(input.approvedChecksum));
  if (
    !blockedReason &&
    !contentAlreadyApproved &&
    input.policy.blockKnowledgeSetCopies &&
    checksum &&
    await checksumExistsInKnowledgeSets(checksum)
  ) {
    blockedReason = "File matches a managed knowledge-set source file";
  }
  const extension = extensionForArtifact(input.relativePath);
  if (
    !blockedReason &&
    !contentAlreadyApproved &&
    input.policy.secretScanEnabled &&
    fileBuffer &&
    ARTIFACT_TEXT_SCAN_EXTENSIONS.has(extension) &&
    fileBuffer.length <= 2 * 1024 * 1024
  ) {
    blockedReason = detectSecretLikeContent(fileBuffer);
  }

  return {
    missing: false,
    updating: false,
    sizeBytes: statBefore.size,
    modifiedAt: statBefore.mtime,
    fileBuffer,
    checksum,
    blockedReason
  };
}

async function checksumExistsInKnowledgeSets(checksum: string): Promise<boolean> {
  const normalizedChecksum = trimOrUndefined(checksum);
  if (!normalizedChecksum) return false;
  const sets = await knowledgeSets.listSummaries();
  for (const knowledgeSet of sets) {
    if (trimOrUndefined(knowledgeSet.status) !== "active" || trimOrUndefined(knowledgeSet.sourceType) !== "managed_upload") {
      continue;
    }
    const items = await knowledgeSets.listItems(knowledgeSet.id);
    for (const item of items) {
      const payload = asRecord(item);
      const itemChecksum = typeof payload?.checksum === "string" ? payload.checksum.trim() : "";
      if (itemChecksum && itemChecksum === normalizedChecksum) return true;
    }
  }
  return false;
}

async function registerGeneratedArtifactsForSession(input: {
  currentUser: CurrentActor;
  session: SessionRecord;
  changes: RuntimeFileChange[];
  answerText?: string;
  changedAfter?: Date;
  brand?: PublicBrandRecord;
}): Promise<ThreadArtifactRecord[]> {
  const threadId = trimOrUndefined(input.session.threadId);
  const workspacePath = trimOrUndefined(input.session.workspace);
  if (!threadId || !workspacePath) return [];

  const thread = input.currentUser.userType === "service"
    ? await threads.get(threadId, input.currentUser.organizationId)
    : await threads.getOwned(threadId, input.currentUser.id, input.currentUser.organizationId);
  if (!thread) return [];
  if (
    input.currentUser.userType === "service" &&
    (
      trimOrUndefined(input.session.threadId) !== thread.id ||
      (
        trimOrUndefined(input.session.userId)
          ? trimOrUndefined(input.session.userId) !== input.currentUser.id
          : !isActionConnectorRuntimeOwner(input.session, input.currentUser)
      )
    )
  ) return [];

  return await registerGeneratedArtifactsForThread({
    actor: input.currentUser,
    session: input.session,
    thread,
    changes: input.changes,
    answerText: input.answerText,
    changedAfter: input.changedAfter,
    brand: input.brand
  });
}

function serviceArtifactActorForThread(thread: ThreadRecord, session?: SessionRecord): CurrentActor {
  return {
    id: trimOrUndefined(thread.userId) ?? trimOrUndefined(session?.userId) ?? `service:${thread.id}`,
    userType: trimOrUndefined(thread.userId ?? session?.userId) ? undefined : "service",
    role: trimOrUndefined(thread.userId ?? session?.userId) ? undefined : "system",
    organizationId: trimOrUndefined(thread.organizationId) ?? trimOrUndefined(session?.organizationId) ?? "system"
  };
}

async function registerGeneratedArtifactsForRuntimeSession(input: {
  sessionId?: string;
  threadId?: string;
  changes: RuntimeFileChange[];
  answerText?: string;
  changedAfter?: Date;
}): Promise<Record<string, unknown>[]> {
  const sessionId = trimOrUndefined(input.sessionId);
  if (!sessionId) return [];
  const session = await sessions.get(sessionId);
  if (!session) return [];

  const threadId = trimOrUndefined(input.threadId) ?? trimOrUndefined(session.threadId);
  if (!threadId) return [];
  const thread = await threads.get(threadId, session.organizationId);
  if (!thread) return [];

  const actor = serviceArtifactActorForThread(thread, session);
  const artifacts = await registerGeneratedArtifactsForThread({
    actor,
    session,
    thread,
    changes: input.changes,
    answerText: input.answerText,
    changedAfter: input.changedAfter
  });
  if (artifacts.length === 0) return [];

  const policy = await resolveArtifactPolicyForActor(actor);
  const contentPart = artifactContentPartForArtifacts(artifacts, policy);
  return contentPart ? [contentPart] : [];
}

async function registerGeneratedArtifactsForThread(input: {
  actor: CurrentActor;
  session: SessionRecord;
  thread: ThreadRecord;
  changes: RuntimeFileChange[];
  answerText?: string;
  changedAfter?: Date;
  brand?: PublicBrandRecord;
}): Promise<ThreadArtifactRecord[]> {
  const threadId = trimOrUndefined(input.thread.id);
  const workspacePath = trimOrUndefined(input.session.workspace) ?? trimOrUndefined(input.thread.workspace);
  if (!threadId || !workspacePath) return [];

  const policy = await resolveArtifactPolicyForActor(input.actor);
  if (!policy.enabled || !policy.autoRegisterGeneratedFiles) return [];

  const codexHome = codexHomeFromRunConfig(input.session.codexRunConfig);
  const codexGeneratedImageChanges = await collectRuntimeGeneratedImageChanges({
    codexHome,
    codexThreadId: input.session.codexThreadId,
    changedAfter: input.changedAfter
  });
  const runtimeChanges = await materializeRuntimeGeneratedImageChanges({
    changes: [...input.changes, ...codexGeneratedImageChanges],
    workspacePath,
    codexHome
  });

  const referencedChanges = extractReferencedArtifactChanges({
    text: input.answerText ?? "",
    workspacePath
  });
  const publishedChanges = await collectPublishedArtifactChanges({
    workspacePath,
    changedAfter: input.changedAfter
  });
  const scannedChanges = await collectGeneratedArtifactChanges({
    workspacePath,
    changedAfter: input.changedAfter,
    allowedExtensions: policy.allowedExtensions
  });
  const skillDraftChanges = await collectSkillDraftChanges({
    workspacePath,
    changedAfter: input.changedAfter
  });
  const candidates = selectGeneratedArtifactChanges({
    publishedChanges,
    referencedChanges,
    runtimeChanges,
    scannedChanges,
    skillDraftChanges
  });
  if (candidates.length === 0) return [];

  const registered: ThreadArtifactRecord[] = [];
  const seen = new Set<string>();
  for (const change of candidates) {
    if (shouldSkipArtifactChange(change)) continue;

    let registeredChange = change;
    let resolved: { absolutePath: string; relativePath: string };
    try {
      resolved = resolveWorkspaceFilePath({ workspacePath, filePath: change.path });
    } catch {
      continue;
    }
    // A file the answer publishes or links from the runtime scratch area (.agent-studio/tmp)
    // would be blocked as a hidden path and cleaned later; publish a copy under outputs/.
    // Scratch files the runtime only touched (scripts, notes) stay where they are.
    if (registeredChange.kind === "text_reference" || registeredChange.kind === "published_artifact") {
      // Two linked scratch files with the same name would share one outputs/ target.
      const scratchTarget = runtimeScratchDeliverableTarget(resolved.relativePath);
      if (scratchTarget && seen.has(scratchTarget)) continue;
      const published = await publishRuntimeScratchDeliverable({
        workspacePath,
        relativePath: resolved.relativePath
      }).catch((error) => {
        console.warn("runtime scratch deliverable publish failed", {
          threadId,
          relativePath: resolved.relativePath,
          detail: error instanceof Error ? error.message : String(error)
        });
        return undefined;
      });
      if (published) {
        registeredChange = { ...change, path: published.relativePath, sourcePath: resolved.relativePath };
        resolved = published;
      }
    }
    if (input.brand?.outputProtectionEnabled) {
      const protectedRelativePath = resolved.relativePath
        .split(path.sep)
        .map((segment) => applyBrandTextPolicy(segment, input.brand!).trim() || "content")
        .join(path.sep);
      if (protectedRelativePath !== resolved.relativePath) {
        const protectedPath = resolveWorkspaceFilePath({ workspacePath, filePath: protectedRelativePath });
        const targetExists = await fs.stat(protectedPath.absolutePath).then(() => true).catch(() => false);
        if (targetExists) continue;
        await fs.mkdir(path.dirname(protectedPath.absolutePath), { recursive: true });
        await fs.rename(resolved.absolutePath, protectedPath.absolutePath);
        resolved = protectedPath;
        registeredChange = { ...change, path: protectedRelativePath };
      }
    }
    if (seen.has(resolved.relativePath)) continue;
    seen.add(resolved.relativePath);

    if (input.brand?.outputProtectionEnabled && [".csv", ".html", ".json", ".log", ".md", ".sql", ".tsv", ".txt", ".xml", ".yaml", ".yml"].includes(path.extname(resolved.relativePath).toLowerCase())) {
      const originalText = await fs.readFile(resolved.absolutePath, "utf8").catch(() => undefined);
      if (originalText !== undefined) {
        const protectedText = applyBrandTextPolicy(originalText, input.brand);
        if (protectedText !== originalText) await fs.writeFile(resolved.absolutePath, protectedText, "utf8");
      }
    }

    const inspection = await inspectArtifactFileForPolicy({
      absolutePath: resolved.absolutePath,
      relativePath: resolved.relativePath,
      policy
    });
    if (inspection.missing || inspection.updating || inspection.sizeBytes === undefined) continue;

    const status = inspection.blockedReason ? "blocked" : "ready";
    const artifactMetadata: Record<string, unknown> = {
      changeKind: registeredChange.kind,
      originalPath: registeredChange.path
    };
    if (registeredChange.sourcePath) artifactMetadata.sourcePath = registeredChange.sourcePath;
    if (registeredChange.metadata) {
      for (const [key, value] of Object.entries(registeredChange.metadata)) {
        if (value !== undefined) artifactMetadata[key] = value;
      }
    }
    const rawDisplayName =
      trimOrUndefined(
        typeof registeredChange.metadata?.displayName === "string" ? registeredChange.metadata.displayName : undefined
      ) ?? path.basename(resolved.relativePath);
    const displayName = input.brand ? applyBrandTextPolicy(rawDisplayName, input.brand) : rawDisplayName;
    const previousArtifact = await threadArtifacts.getByThreadPath(threadId, resolved.relativePath);
    let artifact = await threadArtifacts.upsertForThreadPath({
      organizationId: input.thread.organizationId ?? input.actor.organizationId,
      threadId,
      userId: input.thread.userId ?? input.actor.id,
      source: "assistant_generated",
      relativePath: resolved.relativePath,
      displayName,
      mimeType: mimeTypeForArtifactPath(resolved.relativePath),
      sizeBytes: inspection.sizeBytes,
      checksum: inspection.checksum,
      previewStatus: status,
      downloadStatus: status,
      blockedReason: inspection.blockedReason,
      metadata: artifactMetadata,
      expiresAt: addDays(new Date(), policy.retentionDays)
    });

    const ownerUserId = trimOrUndefined(input.thread.userId);
    if (status === "ready" && inspection.fileBuffer && ownerUserId) {
      const workspaceActor = {
        userId: ownerUserId,
        organizationId: trimOrUndefined(input.thread.organizationId) ?? input.actor.organizationId,
        securityDomainId: trimOrUndefined(input.thread.securityDomainId)
      };
      try {
        const scope = await portalWorkspaces.resolveTaskScope({
          actor: workspaceActor,
          folderId: input.thread.workspaceFolderId
        });
        if (
          input.thread.userWorkspaceId !== scope.workspaceId ||
          input.thread.workspaceFolderId !== scope.folderId
        ) {
          await threads.update(threadId, {
            userWorkspaceId: scope.workspaceId,
            workspaceFolderId: scope.folderId
          });
        }
        const outputTarget = await portalWorkspaces.resolveTaskOutputTarget({
          actor: workspaceActor,
          threadId,
          relativePath: resolved.relativePath
        });
        const preferredFileId =
          outputTarget.preferredFileId ??
          previousArtifact?.workspaceFileId ??
          await portalWorkspaces.latestBoundFileForThreadName({
            actor: workspaceActor,
            threadId,
            name: displayName
          });
        const beforeVersionId =
          outputTarget.previousVersionId ??
          previousArtifact?.workspaceFileVersionId;
        const saved = await portalWorkspaces.saveFile({
          actor: workspaceActor,
          parentId: outputTarget.parentId,
          name: displayName,
          content: inspection.fileBuffer,
          mimeType: mimeTypeForArtifactPath(resolved.relativePath),
          conflict: preferredFileId ? "replace" : "keep_both",
          createdByType: "agent",
          threadId,
          role: "output",
          preferredFileId
        });
        await portalWorkspaces.recordAppliedChange({
          actor: workspaceActor,
          threadId,
          fileId: saved.file.id,
          versionId: saved.version.id,
          kind: beforeVersionId ? "update" : "create",
          beforeVersionId,
          summary: beforeVersionId
            ? `智能体更新了 ${saved.file.name}`
            : `智能体创建了 ${saved.file.name}`
        });
        artifact = await threadArtifacts.linkWorkspaceFile(
          artifact.id,
          saved.file.id,
          saved.version.id
        );
      } catch (error) {
        console.warn(
          `[workspace] Failed to persist generated artifact ${artifact.id}:`,
          error instanceof Error ? error.message : error
        );
      }
    }
    registered.push(artifact);
  }

  return registered;
}

async function sendThreadArtifactContent(input: {
  currentUser: CurrentActor;
  threadId: string;
  artifactId?: string;
  filePath?: string;
  disposition?: "inline" | "attachment";
  preview?: "pdf" | StructuredPreviewMode;
  previewQuery?: Record<string, unknown>;
  enforcePortalSecurityDomain?: boolean;
  authorizedThread?: ThreadRecord;
  req: Request;
  res: Response;
}): Promise<void> {
  const threadId = trimOrUndefined(input.threadId);
  const artifactId = trimOrUndefined(input.artifactId);
  const filePath = trimOrUndefined(input.filePath);
  const actionType = input.disposition === "attachment" ? "download" : "preview";
  const resourceIdForLog = artifactId ?? filePath ?? "unknown";

  const recordAccess = async (resourceId: string, resultStatus: string, metadata?: unknown) => {
    await resourceAccessLogs.record({
      organizationId: input.currentUser.organizationId,
      userId: input.currentUser.id,
      threadId,
      resourceType: "thread_artifact",
      resourceId,
      actionType: `artifact.${actionType}`,
      resultStatus,
      metadata
    });
  };

  if (!threadId || (!artifactId && !filePath)) {
    input.res.status(400).json({ detail: "threadId and artifact reference are required" });
    return;
  }

  const [thread, policy] = await Promise.all([
    input.authorizedThread
      ? Promise.resolve(input.authorizedThread.id === threadId ? input.authorizedThread : undefined)
      : input.enforcePortalSecurityDomain
        ? getPortalReadableThread(threadId, input.currentUser)
        : threads.getOwned(threadId, input.currentUser.id, input.currentUser.organizationId),
    resolveArtifactPolicyForActor(input.currentUser)
  ]);
  if (!thread) {
    input.res.status(404).json({ detail: "Thread does not exist" });
    return;
  }
  if (!policy.enabled) {
    await recordAccess(resourceIdForLog, "denied", { reason: "artifact_access_disabled" });
    input.res.status(403).json({ detail: "Artifact access is disabled" });
    return;
  }
  if (actionType === "preview" && !policy.previewEnabled) {
    await recordAccess(resourceIdForLog, "denied", { reason: "artifact_preview_disabled" });
    input.res.status(403).json({ detail: "Artifact preview is disabled" });
    return;
  }
  if (actionType === "download" && !policy.downloadEnabled) {
    await recordAccess(resourceIdForLog, "denied", { reason: "artifact_download_disabled" });
    input.res.status(403).json({ detail: "Artifact download is disabled" });
    return;
  }

  let artifact: ThreadArtifactRecord | undefined;
  if (artifactId) {
    artifact = await threadArtifacts.getForThread(threadId, artifactId);
  } else if (filePath) {
    const workspacePath = trimOrUndefined(thread.workspace);
    if (!workspacePath) {
      input.res.status(404).json({ detail: "Thread workspace does not exist" });
      return;
    }
    const resolvedForLookup = resolveWorkspaceFilePath({ workspacePath, filePath });
    artifact = await threadArtifacts.getByThreadPath(threadId, resolvedForLookup.relativePath);
  }

  if (!artifact) {
    input.res.status(404).json({ detail: "Artifact does not exist" });
    return;
  }

  if (artifact.expiresAt) {
    const expiresAt = new Date(artifact.expiresAt);
    if (!Number.isNaN(expiresAt.getTime()) && expiresAt.getTime() < Date.now()) {
      await recordAccess(artifact.id, "denied", { reason: "artifact_expired" });
      input.res.status(410).json({ detail: "This file is no longer available. Ask the assistant to generate it again." });
      return;
    }
  }

  if (artifact.workspaceFileId) {
    if (
      artifact.blockedReason ||
      (actionType === "download" ? artifact.downloadStatus : artifact.previewStatus) !== "ready"
    ) {
      await recordAccess(artifact.id, "denied", {
        reason: artifact.blockedReason ?? "artifact_not_ready",
        stable_workspace_file: true
      });
      input.res.status(403).json({
        detail: artifact.blockedReason
          ? `This file cannot be downloaded: ${artifact.blockedReason}`
          : "This file is not available"
      });
      return;
    }
    try {
      const stableFile = await portalWorkspaces.getFile({
        actor: {
          userId: thread.userId ?? input.currentUser.id,
          organizationId: input.currentUser.organizationId,
          securityDomainId: thread.securityDomainId
        },
        fileId: artifact.workspaceFileId,
        versionId: artifact.workspaceFileVersionId
      });
      const fileName = artifact.displayName || stableFile.file.name;
      if (
        actionType === "preview" &&
        await sendOfficePdfPreview(input.res, {
          requested: input.preview === "pdf",
          fileName,
          content: stableFile.content,
          fingerprint: stableFile.version.checksum
        })
      ) {
        await recordAccess(artifact.id, "success", {
          disposition: actionType,
          stable_workspace_file: true,
          workspace_file_id: stableFile.file.id,
          workspace_file_version_id: stableFile.version.id,
          checksum: stableFile.version.checksum
        });
        return;
      }
      if (
        actionType === "preview" &&
        await sendStructuredPreview(input.res, {
          requested: input.preview === "pdf" ? undefined : input.preview,
          fileName,
          content: stableFile.content,
          mimeType: stableFile.version.mimeType || stableFile.file.mimeType || artifact.mimeType || "",
          query: input.previewQuery
        })
      ) {
        await recordAccess(artifact.id, "success", {
          disposition: actionType,
          stable_workspace_file: true,
          workspace_file_id: stableFile.file.id,
          workspace_file_version_id: stableFile.version.id,
          checksum: stableFile.version.checksum
        });
        return;
      }
      const registeredMimeType =
        stableFile.version.mimeType || stableFile.file.mimeType || artifact.mimeType || "";
      input.res.type(
        registeredMimeType && registeredMimeType !== "application/octet-stream"
          ? registeredMimeType
          : path.extname(fileName) || await detectedContentType({ fileName, content: stableFile.content })
      );
      const delivery = await sendBufferContent({
        req: input.req,
        res: input.res,
        content: stableFile.content,
        contentType: String(input.res.getHeader("Content-Type") || "application/octet-stream"),
        contentDisposition:
          `${actionType === "download" ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(fileName)}`
      });
      await recordAccess(artifact.id, delivery.completed ? "success" : "incomplete", {
        disposition: actionType,
        stable_workspace_file: true,
        workspace_file_id: stableFile.file.id,
        workspace_file_version_id: stableFile.version.id,
        checksum: stableFile.version.checksum,
        partial: delivery.partial,
        bytes_sent: delivery.bytesSent
      });
      return;
    } catch (error) {
      if (input.res.headersSent) {
        console.warn(`[workspace] Stable artifact ${artifact.id} delivery did not complete cleanly:`, {
          detail: error instanceof Error ? error.message : String(error)
        });
        return;
      }
      console.warn(`[workspace] Stable artifact ${artifact.id} is unavailable; trying the legacy path:`, {
        detail: error instanceof Error ? error.message : String(error)
      });
    }
  }

  const workspacePath = trimOrUndefined(thread.workspace);
  if (!workspacePath) {
    input.res.status(404).json({ detail: "Thread workspace does not exist" });
    return;
  }
  await restoreThreadOffloadedFiles(workspacePath);
  const resolved = resolveWorkspaceFilePath({ workspacePath, filePath: artifact.relativePath });
  if (resolved.relativePath !== artifact.relativePath) {
    await recordAccess(artifact.id, "denied", { reason: "artifact_path_mismatch" });
    input.res.status(403).json({ detail: "Artifact path is invalid" });
    return;
  }

  const inspection = await inspectArtifactFileForPolicy({
    absolutePath: resolved.absolutePath,
    relativePath: artifact.relativePath,
    policy,
    approvedChecksum:
      artifact.previewStatus === "ready" && artifact.downloadStatus === "ready" && !artifact.blockedReason
        ? artifact.checksum
        : undefined
  });
  if (inspection.missing) {
    input.res.status(404).json({ detail: "Artifact file does not exist" });
    return;
  }
  if (inspection.updating) {
    await recordAccess(artifact.id, "denied", { reason: "artifact_changed_during_download" });
    input.res.status(409).json({ detail: "This file is still being updated. Try the download again in a moment." });
    return;
  }

  const currentChecksum = inspection.checksum;
  const versionChanged = Boolean(currentChecksum && currentChecksum !== artifact.checksum);
  if (versionChanged && hasActiveRuntimeTurnForThread(threadId)) {
    await recordAccess(artifact.id, "denied", { reason: "artifact_is_updating" });
    input.res.status(409).json({
      detail: "This file is still being updated. Try the download again when the current response is complete."
    });
    return;
  }
  const currentStatus = inspection.blockedReason ? "blocked" : "ready";
  const registeredStatus = actionType === "download" ? artifact.downloadStatus : artifact.previewStatus;
  const registrationNeedsRefresh =
    versionChanged ||
    artifact.sizeBytes !== inspection.sizeBytes ||
    registeredStatus !== currentStatus ||
    artifact.blockedReason !== inspection.blockedReason;
  if (registrationNeedsRefresh) {
    const previousMetadata = asRecord(artifact.metadata) ?? {};
    artifact = await threadArtifacts.upsertForThreadPath({
      organizationId: artifact.organizationId ?? thread.organizationId ?? input.currentUser.organizationId,
      threadId,
      userId: artifact.userId ?? thread.userId ?? input.currentUser.id,
      source: artifact.source,
      relativePath: artifact.relativePath,
      displayName: artifact.displayName,
      mimeType: mimeTypeForArtifactPath(artifact.relativePath),
      sizeBytes: inspection.sizeBytes,
      checksum: currentChecksum,
      previewStatus: currentStatus,
      downloadStatus: currentStatus,
      blockedReason: inspection.blockedReason,
      metadata: {
        ...previousMetadata,
        latestVersionApprovedAt: new Date().toISOString(),
        latestFileModifiedAt: inspection.modifiedAt?.toISOString(),
        refreshedOnAccess: true
      },
      expiresAt: versionChanged ? addDays(new Date(), policy.retentionDays) : artifact.expiresAt ? new Date(artifact.expiresAt) : undefined
    });
  }

  if (inspection.blockedReason) {
    await recordAccess(artifact.id, "denied", {
      reason: inspection.blockedReason,
      latest_version_revalidated: registrationNeedsRefresh
    });
    input.res.status(403).json({ detail: `The latest version cannot be downloaded: ${inspection.blockedReason}` });
    return;
  }
  if (!inspection.fileBuffer) {
    input.res.status(409).json({ detail: "This file is not ready to download yet. Try again in a moment." });
    return;
  }
  const fileName = artifact.displayName || path.basename(resolved.absolutePath);
  if (
    actionType === "preview" &&
    await sendOfficePdfPreview(input.res, {
      requested: input.preview === "pdf",
      fileName,
      content: inspection.fileBuffer,
      fingerprint: currentChecksum
    })
  ) {
    await recordAccess(artifact.id, "success", {
      disposition: actionType,
      latest_version_revalidated: registrationNeedsRefresh,
      checksum: currentChecksum
    });
    return;
  }
  if (
    actionType === "preview" &&
    await sendStructuredPreview(input.res, {
      requested: input.preview === "pdf" ? undefined : input.preview,
      fileName,
      content: inspection.fileBuffer,
      mimeType: artifact.mimeType || "",
      query: input.previewQuery
    })
  ) {
    await recordAccess(artifact.id, "success", {
      disposition: actionType,
      latest_version_revalidated: registrationNeedsRefresh,
      checksum: currentChecksum
    });
    return;
  }
  if (inspection.modifiedAt) input.res.setHeader("X-Artifact-Updated-At", inspection.modifiedAt.toISOString());
  input.res.type(
    artifact.mimeType && artifact.mimeType !== "application/octet-stream"
      ? artifact.mimeType
      : path.extname(fileName) || await detectedContentType({ fileName, content: inspection.fileBuffer })
  );
  const delivery = await sendFileContent({
    req: input.req,
    res: input.res,
    absolutePath: resolved.absolutePath,
    contentType: String(input.res.getHeader("Content-Type") || "application/octet-stream"),
    contentDisposition:
      `${actionType === "download" ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(fileName)}`
  });
  await recordAccess(artifact.id, delivery.completed ? "success" : "incomplete", {
    disposition: actionType,
    latest_version_revalidated: registrationNeedsRefresh,
    checksum: currentChecksum,
    partial: delivery.partial,
    bytes_sent: delivery.bytesSent
  });
}

function findWhitelistRoot(candidate: string): string | undefined {
  for (const root of appConfig.workspaceWhitelist) {
    if (candidate === root || candidate.startsWith(`${root}${path.sep}`)) {
      return root;
    }
  }
  return undefined;
}

async function listDirectories(cwd: string): Promise<Array<{ name: string; path: string }>> {
  const entries = await fs.readdir(cwd, { withFileTypes: true });
  const directories = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({
      name: entry.name,
      path: path.join(cwd, entry.name)
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "zh-Hans-CN", { numeric: true, sensitivity: "base" }));
  return directories;
}

const PORTAL_THREAD_ATTACHMENT_MAX_BYTES = 512 * 1024 * 1024;

const uploadRawParser = express.raw({
  type: () => true,
  limit: PORTAL_THREAD_ATTACHMENT_MAX_BYTES
});

function isLocalDevOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    return (
      (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost" || parsed.hostname === "::1") &&
      (parsed.protocol === "http:" || parsed.protocol === "https:")
    );
  } catch {
    return false;
  }
}

function isExactOriginAllowed(origin: string, allowedOrigins: string[]): boolean {
  if (!allowedOrigins.length) return false;
  try {
    const normalized = new URL(origin).origin;
    return allowedOrigins.some((allowed) => {
      try {
        return new URL(allowed).origin === normalized;
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
}

function isAllowedCorsOrigin(origin: string, requestPath = "", requestHost = ""): boolean {
  if (
    requestPath.startsWith("/api/action-connectors/") &&
    isExactOriginAllowed(origin, appConfig.actionConnectorAllowedOrigins)
  ) {
    return true;
  }

  try {
    const parsedOrigin = new URL(origin);
    if (
      (parsedOrigin.protocol === "http:" || parsedOrigin.protocol === "https:") &&
      parsedOrigin.host.toLowerCase() === requestHost.trim().toLowerCase()
    ) {
      return true;
    }
  } catch {
    return false;
  }

  const appBaseUrl = appConfig.appBaseUrl.trim();
  if (appBaseUrl) {
    try {
      if (new URL(origin).origin === new URL(appBaseUrl).origin) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return appConfig.sessionCookie.secure === false && isLocalDevOrigin(origin);
}

function corsOptionsForRequest(req: Request): CorsOptions {
  return {
    credentials: true,
    origin(origin, callback) {
      if (!origin || isAllowedCorsOrigin(origin, req.path, req.header("host") ?? "")) {
        callback(null, true);
        return;
      }
      callback(null, false);
    }
  };
}

app.use(cors((req: Request, callback) => callback(null, corsOptionsForRequest(req))));
app.post(
  "/api/integrations/zendesk/:instanceId/webhook",
  express.raw({
    type: () => true,
    limit: "1mb"
  }),
  async (req: Request, res: Response) => {
    await handleZendeskWebhookRequest(zendesk, req, res, req.params.instanceId);
  }
);
app.post(
  "/api/integrations/zendesk/webhook",
  express.raw({
    type: () => true,
    limit: "1mb"
  }),
  async (req: Request, res: Response) => {
    await handleZendeskWebhookRequest(zendesk, req, res);
  }
);
app.post(
  "/api/integrations/stripe/webhook",
  express.raw({
    type: () => true,
    limit: "1mb"
  }),
  async (req: Request, res: Response) => {
    try {
      const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body ?? "");
      const result = await billingService.handleStripeWebhook(rawBody, req.header("stripe-signature") ?? undefined);
      res.json(result);
    } catch (error) {
      res.status(400).json({ detail: error instanceof Error ? error.message : "Stripe webhook failed" });
    }
  }
);
// Codex app-servers started by this process post their OTEL logs here (see CodexBackgroundUsageCollector).
app.post(CODEX_OTEL_PATH, express.json({ limit: "16mb" }), (req: Request, res: Response) => {
  const codexHome = req.header(CODEX_OTEL_HOME_HEADER) ?? "";
  const signature = req.header(CODEX_OTEL_SIGNATURE_HEADER) ?? "";
  if (!codexBackgroundUsage || !isLocalDeployStatusRequest(req) || !codexHome || !verifyCodexHomeSignature(codexOtelSecret, codexHome, signature)) {
    res.status(404).json({ detail: "Not found" });
    return;
  }
  codexBackgroundUsage.accept(codexHome, req.body, parseCodexOtelBilling(req.header(CODEX_OTEL_BILLING_HEADER)));
  res.json({});
});
// Codex app-servers reach DeepSeek through here so image-heavy threads stay under its body limit.
const deepSeekProxy = createDeepSeekProxyHandler({
  isLocalRequest: isLocalDeployStatusRequest,
  log: (entry) => console.log(JSON.stringify(entry))
});
app.all(`${DEEPSEEK_PROXY_PATH}/:host`, express.raw({ type: () => true, limit: "256mb" }), deepSeekProxy);
app.all(`${DEEPSEEK_PROXY_PATH}/:host/*`, express.raw({ type: () => true, limit: "256mb" }), deepSeekProxy);
// File reads travel as base64 (2 MB files become ~2.7 MB); oversized results are failed explicitly.
app.use("/api/local-bridge", express.json({ limit: "16mb" }), localBridgeBodyErrorHandler(db));
app.use(express.json({ limit: "1mb" }));

// Mutating requests still being handled here; a retiring chat slot exits only
// after they finish, covering work accepted before its run is registered.
let inFlightMutatingRequests = 0;
app.use((req: Request, res: Response, next: NextFunction) => {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") {
    next();
    return;
  }
  inFlightMutatingRequests += 1;
  res.once("close", () => {
    inFlightMutatingRequests -= 1;
  });
  next();
});

function ownedChatRuns(): OwnedRuns {
  const live = <T extends { controller: AbortController }>(runs: Map<string, T>) =>
    [...runs.entries()].filter(([, run]) => !run.controller.signal.aborted).map(([id]) => id);
  return {
    portal_session: live(portalActiveChatRuns),
    portal_run: [
      ...new Set([
        ...[...portalActiveChatRuns.values()].filter((run) => !run.controller.signal.aborted).map((run) => run.runId),
        ...live(portalPreflightChatRuns)
      ])
    ],
    crest_run: live(crestActiveChatRuns),
    action_connector_run: [
      ...new Set([
        ...actionConnectorActiveRuns.keys(),
        ...(proactiveActionConnectorBridge.activeRunIds?.() ?? []),
        ...proactiveActionConnectors.activeRunIds()
      ])
    ]
  };
}

function ownsChatRunLocally(key: RunKey): boolean {
  return ownedChatRuns()[key.kind].includes(key.id);
}

/** Work that keeps a retiring chat slot alive. */
function chatBusyCount(): number {
  if (!runsChatService) return 0;
  const owned = ownedChatRuns();
  return (
    activeRuntimeTurns.size +
    owned.portal_session.length +
    owned.crest_run.length +
    owned.action_connector_run.length +
    scheduledTasks.activeRunCount() +
    zendesk.activeWorkCount() +
    dingtalkBotStream.inFlightCount() +
    inFlightMutatingRequests +
    inFlightForwardCount()
  );
}

if (runsChatService && chatCluster.enabled) {
  app.use(
    createChatClusterRoutingMiddleware({
      cluster: chatCluster,
      instanceId: chatInstanceId,
      resolveRunKey: resolveChatRunKey,
      ownsLocally: ownsChatRunLocally,
      isRetiring: () => Boolean(chatRetirement?.isRetiring()),
      logger: console
    })
  );
}
app.use(createPublicBrandContextMiddleware(publicBrands));

const requireServiceToken = createServiceTokenMiddleware(appConfig.token);

function isLocalNetworkAddress(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const normalized = value.trim().replace(/^::ffff:/, "");
  return normalized === "127.0.0.1" || normalized === "::1" || normalized === "localhost";
}

function isLocalHostHeader(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const normalized = value.trim().toLowerCase();
  return (
    normalized === "127.0.0.1" ||
    normalized.startsWith("127.0.0.1:") ||
    normalized === "localhost" ||
    normalized.startsWith("localhost:") ||
    normalized === "[::1]" ||
    normalized.startsWith("[::1]:")
  );
}

function isLocalDeployStatusRequest(req: Request): boolean {
  if (!isLocalHostHeader(req.header("host"))) {
    return false;
  }
  const forwardedHeader = req.header("x-forwarded-for") ?? "";
  const forwardedAddresses = forwardedHeader
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (forwardedAddresses.some((address) => !isLocalNetworkAddress(address))) {
    return false;
  }
  return isLocalNetworkAddress(req.ip) || isLocalNetworkAddress(req.socket.remoteAddress);
}

app.get("/healthz", (_req: Request, res: Response) => {
  res.json({ ok: true, now: new Date().toISOString() });
});

app.get("/internal/deploy/drain-status", async (req: Request, res: Response) => {
  if (!isLocalDeployStatusRequest(req)) {
    res.status(404).json({ detail: "Not found" });
    return;
  }
  res.setHeader("Cache-Control", "no-store");
  const drainReason = await readDeploymentDrainFiles();
  res.json({
    ok: true,
    now: new Date().toISOString(),
    instance_id: chatInstanceId,
    role: appConfig.serviceRole,
    slot: chatSlot,
    draining: Boolean(drainReason),
    ready: chatRetirement ? chatRetirement.isReady() : !drainReason,
    busy_count: chatBusyCount(),
    retirement: chatRetirement?.snapshot(),
    ...activeRuntimeTurnStatus(),
    active_threads: activeThreadStatus(),
    owned_runs: runsChatService ? ownedChatRuns() : undefined
  });
});

// Caddy health check for blue-green chat: only the slot serving new traffic is ready.
app.get("/internal/ready", (req: Request, res: Response) => {
  if (!isLocalDeployStatusRequest(req)) {
    res.status(404).json({ detail: "Not found" });
    return;
  }
  res.setHeader("Cache-Control", "no-store");
  const ready = chatRetirement ? chatRetirement.isReady() : true;
  res.status(ready ? 200 : 503).json({ ready, instance_id: chatInstanceId, slot: chatSlot });
});

// The chat watchdog timer (agent-studio-chat-watchdog) reports outages and recoveries here
// so they reach super admins over the DingTalk work notice used by other operations alerts.
app.post("/internal/ops/service-health-alert", async (req: Request, res: Response) => {
  if (!isLocalDeployStatusRequest(req)) {
    res.status(404).json({ detail: "Not found" });
    return;
  }
  const parsed = serviceHealthAlertSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ detail: "Invalid service health alert" });
    return;
  }
  try {
    const result = await serviceHealthAlerts.report(parsed.data);
    res.status(result.status === "sent" ? 200 : 502).json(result);
  } catch (error) {
    res.status(500).json({ detail: error instanceof Error ? error.message : "service health alert failed" });
  }
});

app.get("/public-api/branding", async (req: Request, res: Response) => {
  try {
    if (!req.publicBrand && !isLocalHostHeader(req.header("host"))) {
      res.status(421).json({ detail: "Brand domain is not configured" });
      return;
    }
    const branding = req.publicBrand
      ? resolveBrandPublicBranding(req.publicBrand)
      : await resolvePublicBranding(systemSettings);
    res.setHeader("Cache-Control", "public, max-age=60");
    res.setHeader("Vary", "Host");
    res.json(branding);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Failed to read branding";
    res.status(500).json({ detail });
  }
});

app.get("/public-api/external-web-access", async (_req: Request, res: Response) => {
  try {
    const state = await externalWebAccess.getState();
    res.setHeader("Cache-Control", "no-store");
    res.json({ maintenance_enabled: state.maintenanceEnabled });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Failed to read external Web access state";
    res.status(500).json({ detail });
  }
});

app.get("/public-api/branding/assets/:fileName", async (req: Request, res: Response) => {
  try {
    const fileName = String(req.params.fileName || "").trim();
    const asset = await brandingAssetStorage.resolveForRead(fileName);
    if (!asset) {
      res.status(404).json({ detail: "Branding asset does not exist" });
      return;
    }
    const buffer = await fs.readFile(asset.absolutePath);
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.type(asset.mimeType);
    res.status(200).send(buffer);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Failed to read branding asset";
    res.status(400).json({ detail });
  }
});

app.use(
  "/public-api/access-requests",
  createPublicExternalWebGate(externalWebAccess),
  createPublicAccessRequestRouter(accessRequestService)
);

app.use(
  "/public-api/access-request-reviews",
  createPublicExternalWebGate(externalWebAccess),
  createAccessRequestReviewRouter(accessRequestService)
);

app.locals.resolveCodexSkillThreadPath = async (input: {
  req: Request;
  threadId: string;
  requestedPath: string;
}): Promise<string> => {
  const currentUser = currentActorFromRequest(input.req);
  const thread = await getPortalOwnedThread(input.threadId, currentUser);
  if (!thread) {
    throw new Error("Thread does not exist");
  }
  const workspacePath = trimOrUndefined(thread.workspace);
  if (!workspacePath) {
    throw new Error("Thread workspace does not exist");
  }
  await restoreThreadOffloadedFiles(workspacePath);
  return resolveThreadFileAbsolutePath({
    workspacePath,
    uploadDir: getThreadWorkspaceUploadDir(workspacePath, input.threadId),
    filePath: input.requestedPath
  });
};

const crestIntegrationRouter = express.Router();
crestIntegrationRouter.use(createCrestRouter({
  config: appConfig.crest,
  configResolver: resolveActiveCrestIntegrationConfig,
  identities: authIdentities,
  credentials: crestDelegationCredentials
}));
crestIntegrationRouter.post("/chat/stream", async (req: Request, res: Response) => {
  await handleCrestChatStream(req, res);
});
crestIntegrationRouter.post("/chat/cancel", async (req: Request, res: Response) => {
  await handleCrestChatCancel(req, res);
});
crestIntegrationRouter.post("/artifacts/content", async (req: Request, res: Response) => {
  await handleCrestArtifactContent(req, res);
});
const dwsIntegrationRouter = createDwsRouter({
  executor: dwsExecutor,
  resolveIdentity: resolveDwsUserIdentity
});
const proactiveActionConnectorBridge = new DurableActionConnectorToolBridge(db);
const proactiveActionConnectorLeases = new ProactiveLeaseService(db);
const proactiveActionConnectors = new ProactiveActionConnectorService(
  db,
  proactiveActionConnectorBridge,
  runActionConnectorCodexChat
);

registerCommonApiRoutes(app, {
  currentUserMiddleware: createCurrentUserMiddleware({
    users,
    memberships: organizationMemberships,
    cookies: sessionCookies
  }),
  authRouter: createAuthRouter({
    users,
    cookies: sessionCookies,
    dingtalkClient,
    dingtalkConfig: appConfig.dingtalk,
    crestConfig: appConfig.crest,
    crestConfigResolver: resolveActiveCrestIntegrationConfig,
    crestDelegationCredentials,
    oauthStates,
    identities: authIdentities,
    memberships: organizationMemberships,
    organizations,
    invites: organizationInvites,
    challenges: loginChallenges,
    emailSender: authEmailSender,
    appBaseUrl: appConfig.appBaseUrl,
    sessionCookieReady: Boolean(appConfig.sessionCookie.secret),
    accessRequests: {
      markActivatedFromInvite: (organizationInviteId, userId) =>
        accessRequestService.markActivatedFromInvite(organizationInviteId, userId)
    },
    systemSettings,
    externalWebAccess,
    publicBrands
  }),
  rbacAdminRouter: createRbacRouter({
    roles,
    permissions,
    userRoles,
    rolePermissions,
    audits: adminAuditLogs,
    policies: policyService,
    requirePermission,
    db: db as never
  }),
  adminRouter: createAdminRouter({
    users,
    threads,
    isThreadActive: isThreadActiveForAdmin,
    listSteerEvents: (threadId) => portalSteerEvents.listForThread(threadId),
    listSendFailures: (threadId) => portalSendFailures.listForThread(threadId),
    sessions: {
      countActive: async () => liveRuntimeThreads.size
    },
    syncService: orgSyncService,
    orgSyncConfig: appConfig.orgSync,
    broadcastRouter: createBroadcastAdminRouter({
      broadcasts,
      service: broadcastService,
      requirePermission
    }),
    trainingCatalogRouter: createTrainingCatalogAdminRouter({
      service: trainingCatalog,
      requirePermission
    }),
    recoveryRouter: createConversationRecoveryRouter(conversationRecovery),
    productFeedbackReply,
    securityDomains,
    securityDomainAccess,
    conversationSecurityReviewTest: (input) => conversationSecurityReview.testReview(input)
  }),
  publicBrandAdminRouter: createPublicBrandAdminRouter(publicBrands, publicBrandEmailTransports),
  integrationCenterRouter: createIntegrationCenterRouter({
    service: integrationCenter,
    requirePermission,
    dingtalkBot: {
      getStatus: (instanceId) => dingtalkBotStream.getStatuses(instanceId),
      restart: (instanceId) => dingtalkBotStream.restart(instanceId),
      listRecentConversations: (instanceId, take) => conversationRecords.listRecentExternalConversations(instanceId, take)
    },
    hostAccess: {
      list: (instanceId) => connectorHostAccess(db, instanceId),
      createKey: (instanceId, input) => createHostKey(db, instanceId, input),
      revokeKey: (instanceId, keyId) => revokeHostKey(db, instanceId, keyId),
      revokeDevice: (instanceId, deviceId) => revokeConnectorDevice(db, instanceId, deviceId)
    }
  }),
  monitoringAdminRouter: createMonitoringRouter({
    requirePermission,
    resourceAccessLogs: resourceAccessLogRepository,
    usageLedger,
    usageRollups: usageRollupRepository,
    sessions,
    users,
    organizations,
    departments,
    quotaPolicies,
    costProfiles,
    holidayCalendarSync,
    alertRules,
    alertEvents,
    notificationRecords,
    quotaSnapshots: codexQuotaSnapshotRepository,
    quotaSnapshotIntervalMs: codexQuotaSnapshotService.intervalMs
  }),
  resourcesAdminRouter: createResourcesAdminRouter({
    knowledgeSets,
    resourcePolicies,
    storage: knowledgeSetStorage,
    requirePermission,
    resourceAccessLogs
  }),
  modeAdminRouter: createModeAdminRouter({
    runProfiles,
    skillPackages,
    agentModes,
    resourcePolicies,
    nativeCodexSkills,
    modelCatalog: codexModelCatalog
  }),
  codexMemoryAdminRouter: createCodexMemoryAdminRouter({
    sessionHomeRoot: appConfig.codex.sessionHomeRoot,
    requirePermission,
    llmSecretStore: {
      getState: getCodexMemoryLlmSecretStatus,
      update: updateCodexMemoryLlmSecret
    },
    enterpriseContext,
    getSharedRuntimeStatus: async () => {
      const settings =
        (await codexProviders.getPublishedSystemSettings())?.payload.pythonRuntime ??
        createDefaultSystemSettingsPayload().pythonRuntime;
      await syncSharedRuntimeCleanupPolicy(settings).catch((error) => {
        console.warn("shared runtime cleanup policy sync failed", error instanceof Error ? error.message : String(error));
      });
      return inspectSharedRuntime({ settings, codexHome: appConfig.codex.baseHome });
    },
    users,
    agentModes,
    listIntegrationInstancesByIds: async (ids) => {
      if (!ids.length) return [];
      return db.integrationInstance.findMany({
        where: { id: { in: ids } },
        select: {
          id: true,
          type: true,
          slug: true,
          name: true,
          status: true
        }
      });
    }
  }),
  adminSkillRouter: createAdminCodexSkillRouter(codexSkillService),
  skillCatalogAdminRouter: createSkillCatalogAdminRouter(skillCatalog),
  dwsRouter: dwsIntegrationRouter,
  clientErrorReportRouter: createClientErrorReportRouter(),
  liveCardsEventRouter: createLiveCardsEventRouter(),
  portalPresenceRouter: createPortalPresenceRouter({ getDb: () => db as never, logger: console }),
  sendFailureRouter: createPortalSendFailureRouter({
    record: recordPortalSendFailure,
    resolveOwnedThreadId: async (rawThreadId, req) => {
      const actor = currentActorFromRequest(req);
      const row = await db.thread.findFirst({
        where: { userId: actor.id, OR: [{ id: rawThreadId }, { externalId: rawThreadId }] },
        select: { id: true }
      });
      return row?.id;
    }
  }),
  portalRouter: createPortalRouter({
    runtimeOptions: portalRuntimeOptions,
    modelCatalog: codexModelCatalog,
    listDepartmentIdsForUser: (userId) => listDepartmentSubjectIdsForUser(userId),
    getUserReasoningEffort: (userId) => users.getRuntimeReasoningEffort(userId),
    productFeedback,
    customerExperienceIssues,
    subscriptionEntitlements
  }),
  resourcesPortalRouter: createResourcesPortalRouter({
    knowledgeSets,
    storage: knowledgeSetStorage,
    policies: policyService,
    listDepartmentIdsForUser: (userId) => listDepartmentSubjectIdsForUser(userId),
    publicBrands
  }),
  portalSkillRouter: createPortalCodexSkillRouter(codexSkillService),
  localBridgeRouter: createLocalBridgeRouter(db, { isTaskRunning: isPortalThreadRunningInCluster }),
  externalWebAccessMiddleware: createAuthenticatedExternalWebGate(externalWebAccess),
  serviceTokenMiddleware: requireServiceToken,
  zendeskRouter: createZendeskAdminRouter(zendesk),
  crestRouter: crestIntegrationRouter,
  actionConnectorProvisionRouter: createActionConnectorProvisionRouter({
    db: db as unknown as IntegrationInstanceRepositoryDb,
    attachments: actionConnectorAttachments,
    getConversationMessages: getActionConnectorConversationMessages,
    cancelRun: cancelActionConnectorRun,
    sendArtifact: sendActionConnectorArtifact,
    pairLocalDevice: (input) => pairConnectorDevice(db, input.connectorId, { name: input.name, platform: input.platform }, input.presentedToken),
    createHostKey: (input) => createHostKey(db, input.connectorId, { label: input.label })
  }),
  actionConnectorRuntimeRouter: createActionConnectorRuntimeRouter({
    db: db as unknown as IntegrationInstanceRepositoryDb,
    codexRunner: runActionConnectorCodexChat,
    bridge: runsChatService ? proactiveActionConnectorBridge : undefined,
    proactive: runsChatService ? proactiveActionConnectors : undefined,
    proactiveLeases: runsChatService ? proactiveActionConnectorLeases : undefined,
    serviceTokenMiddleware: requireServiceToken
  })
});

const scheduledTaskSessionCookies = createSessionCookieManager({
  cookieName: appConfig.sessionCookie.name,
  secret: appConfig.sessionCookie.secret,
  maxAgeMs: 2 * 60 * 60_000,
  secure: appConfig.sessionCookie.secure,
  sameSite: "lax"
});
const dingtalkPush = new DingTalkPushService(db, dingtalkBotStream, console);
const scheduledTasks = new ScheduledTaskService({
  db,
  executeTurn: createLoopbackScheduledTurnExecutor({
    baseUrl: `http://127.0.0.1:${appConfig.port}`,
    // The cookie never leaves this host: it only authenticates the loopback
    // requests that replay the portal chat flow for the task owner.
    createSessionCookie: (userId, organizationId) =>
      scheduledTaskSessionCookies.create(userId, organizationId).split(";")[0],
    resolveHostHeader: async (organizationId) => {
      const brand = await publicBrands.getForOrganization(organizationId).catch(() => undefined);
      for (const candidate of [brand?.primaryBaseUrl, appConfig.appBaseUrl]) {
        try {
          if (candidate) return new URL(candidate).host;
        } catch {
          // Try the next candidate.
        }
      }
      return undefined;
    }
  }),
  push: dingtalkPush,
  appBaseUrl: appConfig.appBaseUrl,
  getDrainReason: readDeploymentDrainFiles,
  logger: console
});
const notificationSubscriptions = new NotificationSubscriptionService({
  db,
  push: dingtalkPush,
  logger: console
});
const portalMemory = new PortalMemoryService({
  sessionHomeRoot: appConfig.codex.sessionHomeRoot,
  // Homes created before organizations were keyed by slug live under the organization id.
  organizationAliases: { [INTERNAL_ORGANIZATION_ID]: INTERNAL_ORGANIZATION_SLUG }
});
const portalMemoryTranslations = new MemoryTranslationService({
  async resolveLlmConfig() {
    const settings =
      (await codexProviders.getPublishedSystemSettings())?.payload.codexMemory ??
      createDefaultSystemSettingsPayload().codexMemory;
    return resolveCodexMemoryLlmConfig(
      settings,
      await codexProviders.resolveActiveProviderSnapshot(),
      await getCodexMemoryLlmSecretState()
    );
  },
  recordDirectUsage: (input) => usageRecorder.recordDirectUsage(input),
  logger: console
});

function requireInternalPortalActorForFeature(req: Request, res: Response, next: NextFunction) {
  try {
    if (isInternalPortalActor(currentActorFromRequest(req))) {
      next();
      return;
    }
  } catch {
    res.status(401).json({ detail: "Authentication required" });
    return;
  }
  res.status(403).json({ detail: "This feature is available to internal members only" });
}

app.use(
  "/api/portal/scheduled-tasks",
  requireInternalPortalActorForFeature,
  createScheduledTaskRouter({
    service: scheduledTasks,
    resolveActor(req) {
      const actor = currentActorFromRequest(req);
      return { userId: actor.id, organizationId: actor.organizationId };
    },
    isDingTalkAvailable: async (userId) =>
      dingtalkPush.isAvailable() &&
      Boolean((await db.user.findUnique({ where: { id: userId }, select: { dingtalkUserId: true } }))?.dingtalkUserId)
  })
);

app.use(
  "/api/portal/notification-subscriptions",
  requireInternalPortalActorForFeature,
  createNotificationSubscriptionRouter({
    service: notificationSubscriptions,
    push: dingtalkPush,
    db,
    resolveViewer(req) {
      const actor = currentActorFromRequest(req);
      return { userId: actor.id, organizationId: actor.organizationId, internal: isInternalPortalActor(actor) };
    },
    canManageShared: (userId) => hasUserPermission(userId, "integration.write")
  })
);

app.use(
  "/api/portal/memory",
  createPortalMemoryRouter({
    service: portalMemory,
    translations: portalMemoryTranslations,
    resolveActor(req) {
      const actor = currentActorFromRequest(req);
      return { userId: actor.id, organizationId: actor.organizationId };
    },
    getSettings: async () => {
      const settings =
        (await codexProviders.getPublishedSystemSettings())?.payload.codexMemory ??
        createDefaultSystemSettingsPayload().codexMemory;
      // Users see "learning" only when memories are really generated for the active provider.
      const providerKind = (await codexProviders.resolveActiveProviderSnapshot()).kind;
      return { ...settings, generateMemories: codexMemoryGenerationActive(providerKind, settings) };
    },
    resolveModeNames: async (modeIds) =>
      Object.fromEntries(
        (await db.agentMode.findMany({ where: { id: { in: modeIds } }, select: { id: true, name: true } })).map((mode) => [mode.id, mode.name])
      )
  })
);

const personalUsage = createPersonalUsageService({ db, ledger: usageLedger });
const teamUsage = createTeamUsageService({
  db,
  ledger: usageLedger,
  personalUsage,
  previewGrants: () => process.env.TEAM_USAGE_PREVIEW_GRANTS
});

app.get("/api/portal/home-profile", async (req: Request, res: Response) => {
  try {
    const actor = currentActorFromRequest(req);
    const internal = isInternalPortalActor(actor);
    const departmentId = internal ? await departmentMemberships.getPreferredDepartmentIdForUser(actor.id) : undefined;
    const department = departmentId
      ? await db.department.findUnique({ where: { id: departmentId }, select: { name: true } })
      : null;
    const membership = departmentId
      ? await db.departmentMembership.findFirst({ where: { userId: actor.id, departmentId }, select: { position: true } })
      : null;
    const departmentName = department?.name ?? null;
    res.setHeader("Cache-Control", "private, no-store");
    res.json({
      audience: internal ? "internal" : "external",
      department_name: departmentName,
      position: membership?.position ?? null,
      role_key: internal ? classifyPortalRole(departmentName, membership?.position) : "customer"
    });
  } catch (error) {
    res.status(400).json({ detail: error instanceof Error ? error.message : "Failed to load home profile" });
  }
});

app.get("/api/portal/me/usage", requireInternalPortalActorForFeature, async (req: Request, res: Response) => {
  try {
    const actor = currentActorFromRequest(req);
    const summary = await personalUsage.summarize({
      userId: actor.id,
      period: typeof req.query.period === "string" ? req.query.period : undefined,
      timezone: typeof req.query.tz === "string" ? req.query.tz : undefined
    });
    res.setHeader("Cache-Control", "private, no-store");
    res.json(summary);
  } catch (error) {
    res.status(400).json({ detail: error instanceof Error ? error.message : "Failed to load usage" });
  }
});

function usageQuery(req: Request) {
  return {
    period: typeof req.query.period === "string" ? req.query.period : undefined,
    timezone: typeof req.query.tz === "string" ? req.query.tz : undefined
  };
}

app.get("/api/portal/me/usage/ranking", requireInternalPortalActorForFeature, async (req: Request, res: Response) => {
  try {
    const actor = currentActorFromRequest(req);
    res.setHeader("Cache-Control", "private, no-store");
    res.json(await teamUsage.ranking({ viewerId: actor.id, ...usageQuery(req) }));
  } catch (error) {
    res.status(400).json({ detail: error instanceof Error ? error.message : "Failed to load usage ranking" });
  }
});

app.get("/api/portal/me/usage/company", requireInternalPortalActorForFeature, async (req: Request, res: Response) => {
  try {
    const actor = currentActorFromRequest(req);
    res.setHeader("Cache-Control", "private, no-store");
    res.json(await teamUsage.company({ viewerId: actor.id, ...usageQuery(req) }));
  } catch (error) {
    res.status(400).json({ detail: error instanceof Error ? error.message : "Failed to load company usage" });
  }
});

app.get("/api/portal/me/team-usage", requireInternalPortalActorForFeature, async (req: Request, res: Response) => {
  try {
    const actor = currentActorFromRequest(req);
    res.setHeader("Cache-Control", "private, no-store");
    res.json(await teamUsage.team({ viewerId: actor.id, ...usageQuery(req) }));
  } catch (error) {
    res.status(error instanceof TeamUsageAccessError ? 403 : 400).json({ detail: error instanceof Error ? error.message : "Failed to load team usage" });
  }
});

app.get("/api/portal/me/team-usage/:userId", requireInternalPortalActorForFeature, async (req: Request, res: Response) => {
  try {
    const actor = currentActorFromRequest(req);
    res.setHeader("Cache-Control", "private, no-store");
    res.json(await teamUsage.member({ viewerId: actor.id, memberId: String(req.params.userId), ...usageQuery(req) }));
  } catch (error) {
    res.status(error instanceof TeamUsageAccessError ? 403 : 400).json({ detail: error instanceof Error ? error.message : "Failed to load member usage" });
  }
});

app.use(
  "/api/portal/workspace",
  createPortalWorkspaceRouter({
    service: portalWorkspaces,
    async resolveActor(req) {
      const currentUser = currentActorFromRequest(req);
      return {
        userId: currentUser.id,
        organizationId: currentUser.organizationId,
        securityDomainId: await portalSecurityDomainIdForActor(currentUser)
      };
    }
  })
);

app.use(
  "/api/portal/training",
  createTrainingCatalogRouter({
    service: trainingCatalog,
    async resolveViewer(req) {
      const currentUser = currentActorFromRequest(req);
      return {
        userId: currentUser.id,
        organizationId: currentUser.organizationId,
        organizationType: currentUser.organizationType || "",
        membershipType: currentUser.membershipType
      };
    }
  })
);

app.use("/api/admin", createAdminBillingRouter(billingService));
app.use(
  "/api/portal",
  createPortalBillingRouter(billingService, {
    subscriptionEntitlements,
    publicBrands
  })
);

app.use(
  "/api/admin/access-requests",
  createAdminAccessRequestRouter(accessRequestService)
);

const orgTeamService = createOrgTeamService({
  store: createPrismaOrgTeamStore(db),
  getBrand: async (publicBrandId) => publicBrands.getById(publicBrandId),
  getSubscription: async (organizationId) => {
    const grant = await subscriptionGrants.getByPrincipal("organization", organizationId);
    if (!grant) return undefined;
    const evaluation = await subscriptionEntitlements.evaluateGrant({
      principalType: "organization",
      principalId: organizationId,
      grant
    });
    return {
      planName: evaluation.plan?.name,
      maxMembers: evaluation.plan?.maxMembers,
      completedTurnLimit: evaluation.limits.monthlyCompletedTurnLimit,
      usedCompletedTurns: evaluation.usage?.usedCompletedTurns ?? null,
      remainingCompletedTurns: evaluation.usage?.remainingCompletedTurns ?? null,
      cycleEndsAt: evaluation.usage?.cycleEndsAt,
      expiresAt: grant.expiresAt,
      accessStatus: evaluation.access.status
    };
  },
  emailSender: authEmailSender,
  notifyPlatformAdmins: (input) => adminEmailNotifications.notifyPlatformAdmins(input),
  appBaseUrl: appConfig.appBaseUrl,
  defaultPlatformName: () => resolvePublicPlatformName(systemSettings),
  logger: console
});
app.use("/api/admin/org-team", createOrgTeamAdminRouter(orgTeamService));
app.use("/api/org-team", createOrgTeamPortalRouter(orgTeamService));
app.use(
  "/public-api/org-join-requests",
  createPublicExternalWebGate(externalWebAccess),
  createOrgJoinRequestPublicRouter(orgTeamService)
);

app.use("/api/access-requests-review", createAccessRequestReviewRouter(accessRequestService));

app.use(
  "/api/ai-response-reviews",
  createAiResponseReviewRouter({
    db: db as unknown as AiResponseReviewRepositoryDb,
    afterSubmit: completeDingTalkAiResponseReviewTodo
  })
);

app.use(
  "/openai/v1",
  createOpenAICompatibleRouter({
    runtime: managedRouterRuntime,
    createRuntimeForRequest: async (input) => {
      const [providerSnapshot, runtimeLaunch] = await Promise.all([
        resolveProviderSnapshot(),
        resolveRuntimeLaunchConfig({
          workspace: input.workspace,
          codexRunConfig: input.codexRunConfig
        })
      ]);
      return createRuntimeForProviderSnapshot(providerSnapshot, {
        configOverrides: runtimeLaunch.configOverrides,
        envOverrides: {
          ...(runtimeLaunch.envOverrides ?? {}),
          CODEX_HOME: input.codexHome
        }
      });
    },
    materializeCodexHome: materializeSharedIntegrationCodexHomeForRunConfig,
    integrationsDb: db as never,
    agentModes,
    runProfiles,
    knowledgeSets,
    knowledgeSetStorage,
    usageRecorder: {
      // Requests run on the active provider (see createRuntimeForRequest above).
      recordCodexUsage: async (input) =>
        usageRecorder.recordCodexUsage({ ...input, provider: input.provider ?? (await resolveProviderSnapshot()).kind })
    },
    codexExecution,
    systemSettings,
    sessionWorkspaceRoot: appConfig.sessionWorkspaceRoot,
    defaultModel: appConfig.defaultModel,
    defaultReasoningEffort: appConfig.defaultReasoningEffort
  })
);

app.use(
  createCollaborationRouter({
    collaboration: {
      getThreadCollaborationView: (input) => collaborationReadService.getThreadCollaborationView(input),
      replaceShares: (input) => collaborationShareService.replaceShares(input),
      addComment: (input) => collaborationCommentService.addComment(input),
      setAssignment: (input) => collaborationAssignService.setAssignment(input),
      setFollowers: (input) => collaborationAssignService.setFollowers(input),
      setCaptureMark: (input) => collaborationCaptureService.setCaptureMark(input)
    },
    inbox: inboxItems,
    listDepartmentIdsForUser: (userId) => listDepartmentSubjectIdsForUser(userId)
  })
);

app.get("/api/fs/directories", async (req: Request, res: Response) => {
  try {
    const query = browseDirectoriesSchema.parse({
      path: typeof req.query.path === "string" ? req.query.path : undefined
    });
    const cwd = resolveWorkspace(query.path);
    const root = findWhitelistRoot(cwd);
    if (!root) {
      throw new Error("Workspace is not within the allowed whitelist");
    }

    const directories = await listDirectories(cwd);
    let parent: string | null = null;
    if (cwd !== root) {
      const parentCandidate = path.dirname(cwd);
      parent =
        parentCandidate === root || parentCandidate.startsWith(`${root}${path.sep}`)
          ? parentCandidate
          : root;
    }

    res.json({
      roots: appConfig.workspaceWhitelist,
      cwd,
      parent,
      directories
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Failed to read directory";
    res.status(400).json({ detail });
  }
});

app.post("/api/threads/:threadId/attachments", uploadRawParser, async (req: Request, res: Response) => {
  try {
    const currentUser = currentActorFromRequest(req);
    const threadId = String(req.params.threadId || "").trim();
    if (!threadId) {
      res.status(400).json({ detail: "threadId is required" });
      return;
    }

    const thread = await getPortalOwnedThread(threadId, currentUser);
    if (!thread) {
      res.status(404).json({ detail: "Thread does not exist" });
      return;
    }

    const payload = req.body;
    if (!Buffer.isBuffer(payload) || payload.length === 0) {
      res.status(400).json({ detail: "Upload payload is empty" });
      return;
    }

    const safeName = sanitizeUploadFilename(String(req.headers["x-file-name"] || ""));
    const mimeType = normalizeMimeType(String(req.headers["x-file-type"] || ""));
    const expectedSize = Number(String(req.headers["x-file-size"] || "0"));
    if (Number.isFinite(expectedSize) && expectedSize > 0 && expectedSize !== payload.length) {
      res.status(400).json({ detail: "Upload size does not match the declared file size" });
      return;
    }

    let workspacePath = trimOrUndefined(thread.workspace);
    if (!workspacePath) {
      const allocated = await allocateUserAgentWorkspacePath({
        currentUser,
        modeHint: modeIdFromRunConfig(thread.codexRunConfig),
        securityDomainId: thread.securityDomainId,
        threadId
      });
      workspacePath = allocated.workspacePath;
      await applyWorkspaceAgentsMdForMode(allocated.modeId, workspacePath);
      await threads.update(threadId, { workspace: workspacePath });
    }

    const uploadDir = getThreadWorkspaceUploadDir(workspacePath, threadId);
    await fs.mkdir(uploadDir, { recursive: true });

    const id = createUploadAttachmentId();
    const storedName = `${Date.now()}-${id}-${safeName}`;
    const absolutePath = path.join(uploadDir, storedName);
    await fs.writeFile(absolutePath, payload);
    const workspaceActor = {
      userId: currentUser.id,
      organizationId: currentUser.organizationId,
      securityDomainId: thread.securityDomainId
    };
    const scope = await portalWorkspaces.resolveTaskScope({
      actor: workspaceActor,
      folderId: thread.workspaceFolderId
    });
    if (
      thread.userWorkspaceId !== scope.workspaceId ||
      thread.workspaceFolderId !== scope.folderId
    ) {
      await threads.update(threadId, {
        userWorkspaceId: scope.workspaceId,
        workspaceFolderId: scope.folderId
      });
    }
    const savedWorkspaceFile = await portalWorkspaces.saveFile({
      actor: workspaceActor,
      parentId: scope.folderId,
      name: safeName,
      content: payload,
      mimeType,
      conflict: "keep_both",
      createdByType: "user",
      threadId,
      role: "input"
    });

    const relativePath = normalizeRelativePath(path.relative(uploadDir, absolutePath));
    res.json({
      attachment: {
        id,
        name: safeName,
        mime_type: mimeType,
        bytes: payload.length,
        path: normalizeRelativePath(path.relative(workspacePath, absolutePath)),
        relative_path: relativePath,
        workspace_file_id: savedWorkspaceFile.file.id,
        workspace_file_version_id: savedWorkspaceFile.version.id
      }
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Failed to upload attachment";
    res.status(400).json({ detail });
  }
});

app.get("/api/threads/:threadId/attachments/:attachmentId/content", async (req: Request, res: Response) => {
  try {
    const currentUser = currentActorFromRequest(req);
    const threadId = String(req.params.threadId || "").trim();
    const attachmentId = String(req.params.attachmentId || "").trim().toLowerCase();
    if (!threadId) {
      res.status(400).json({ detail: "threadId is required" });
      return;
    }
    if (!/^[a-f0-9]{12}$/i.test(attachmentId)) {
      res.status(400).json({ detail: "attachmentId is invalid" });
      return;
    }

    const query = attachmentContentQuerySchema.parse({
      relative_path: typeof req.query.relative_path === "string" ? req.query.relative_path : undefined
    });

    const thread = await getPortalReadableThread(threadId, currentUser);
    if (!thread) {
      res.status(404).json({ detail: "Thread does not exist" });
      return;
    }

    if (isExternalActor(currentUser)) {
      res.status(403).json({ detail: "External users cannot download source attachments" });
      return;
    }

    if (attachmentIdFromRelativePath(query.relative_path) !== attachmentId) {
      res.status(403).json({ detail: "Attachment id does not match the requested file" });
      return;
    }

    const workspacePath = trimOrUndefined(thread.workspace);
    if (!workspacePath) {
      res.status(404).json({ detail: "Thread workspace does not exist" });
      return;
    }

    const absolutePath = await resolveExistingThreadFileAbsolutePath({
      workspacePath,
      threadId,
      relativePath: query.relative_path
    });

    const stat = await fs.stat(absolutePath).catch(() => null);
    if (!stat || !stat.isFile()) {
      res.status(404).json({ detail: "Attachment file does not exist" });
      return;
    }

    const fileName = uploadDisplayNameFromStoredPath(absolutePath);
    const ext = path.extname(fileName);
    const fileBuffer = await fs.readFile(absolutePath);

    res.setHeader("Cache-Control", "private, max-age=60");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Length", String(stat.size));
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`);
    res.type(ext || "application/octet-stream");
    res.status(200).send(fileBuffer);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Failed to download attachment";
    res.status(400).json({ detail });
  }
});

app.get("/api/threads/:threadId/files/content", async (req: Request, res: Response) => {
  try {
    const currentUser = currentActorFromRequest(req);
    const threadId = String(req.params.threadId || "").trim();
    if (!threadId) {
      res.status(400).json({ detail: "threadId is required" });
      return;
    }

    const query = threadFileContentQuerySchema.parse({
      relative_path: typeof req.query.relative_path === "string" ? req.query.relative_path : undefined,
      path: typeof req.query.path === "string" ? req.query.path : undefined,
      preview: typeof req.query.preview === "string" ? req.query.preview : undefined,
      offset: typeof req.query.offset === "string" ? req.query.offset : undefined,
      limit: typeof req.query.limit === "string" ? req.query.limit : undefined,
      search: typeof req.query.search === "string" ? req.query.search : undefined,
      sheet: typeof req.query.sheet === "string" ? req.query.sheet : undefined,
      row_offset: typeof req.query.row_offset === "string" ? req.query.row_offset : undefined,
      row_limit: typeof req.query.row_limit === "string" ? req.query.row_limit : undefined,
      column_offset: typeof req.query.column_offset === "string" ? req.query.column_offset : undefined,
      column_limit: typeof req.query.column_limit === "string" ? req.query.column_limit : undefined
    });

    const thread = await getPortalReadableThread(threadId, currentUser);
    if (!thread) {
      res.status(404).json({ detail: "Thread does not exist" });
      return;
    }

    if (isExternalActor(currentUser)) {
      res.status(403).json({ detail: "External users can only preview or download approved artifacts" });
      return;
    }

    const workspacePath = trimOrUndefined(thread.workspace);
    if (!workspacePath) {
      res.status(404).json({ detail: "Thread workspace does not exist" });
      return;
    }

    const absolutePath = await resolveExistingThreadFileAbsolutePath({
      workspacePath,
      threadId,
      relativePath: query.relative_path,
      filePath: query.path
    });

    const stat = await fs.stat(absolutePath).catch(() => null);
    if (!stat || !stat.isFile()) {
      res.status(404).json({ detail: "File does not exist" });
      return;
    }

    const fileName = path.basename(absolutePath);
    if (
      await sendOfficePdfPreview(res, {
        requested: query.preview === "pdf",
        fileName,
        sourcePath: absolutePath
      })
    ) {
      return;
    }
    if (
      await sendStructuredPreview(res, {
        requested: query.preview === "pdf" ? undefined : query.preview,
        fileName,
        sourcePath: absolutePath,
        query
      })
    ) {
      return;
    }
    const ext = path.extname(fileName);
    const fileBuffer = await fs.readFile(absolutePath);

    res.setHeader("Cache-Control", "private, max-age=60");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(fileName)}`);
    res.type(ext || await detectedContentType({ fileName, sourcePath: absolutePath }));
    res.status(200).send(fileBuffer);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Failed to read file";
    res.status(400).json({ detail });
  }
});

app.get("/api/threads/:threadId/artifacts", async (req: Request, res: Response) => {
  try {
    const currentUser = currentActorFromRequest(req);
    const threadId = String(req.params.threadId || "").trim();
    if (!threadId) {
      res.status(400).json({ detail: "threadId is required" });
      return;
    }

    const thread = await getPortalReadableThread(threadId, currentUser);
    if (!thread) {
      res.status(404).json({ detail: "Thread does not exist" });
      return;
    }

    const policy = await resolveArtifactPolicyForActor(currentUser);
    const artifacts = policy.enabled ? await threadArtifacts.listForThread(threadId) : [];
    res.json({
      policy: artifactPolicyOut(policy),
      artifacts: artifacts.map(artifactOut)
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Failed to list artifacts";
    res.status(400).json({ detail });
  }
});

app.get("/api/threads/:threadId/artifacts/resolve", async (req: Request, res: Response) => {
  try {
    const currentUser = currentActorFromRequest(req);
    const threadId = String(req.params.threadId || "").trim();
    const query = artifactResolveQuerySchema.parse({
      path: typeof req.query.path === "string" ? req.query.path : ""
    });
    const thread = await getPortalReadableThread(threadId, currentUser);
    if (!thread) {
      res.status(404).json({ detail: "Thread does not exist" });
      return;
    }

    const policy = await resolveArtifactPolicyForActor(currentUser);
    if (!policy.enabled) {
      res.status(403).json({ detail: "Artifact access is disabled" });
      return;
    }

    const workspacePath = trimOrUndefined(thread.workspace);
    if (!workspacePath) {
      res.status(404).json({ detail: "Thread workspace does not exist" });
      return;
    }
    const resolved = resolveWorkspaceFilePath({ workspacePath, filePath: query.path });
    const artifact = await threadArtifacts.getByThreadPath(threadId, resolved.relativePath);
    if (!artifact) {
      res.status(404).json({ detail: "This file has not been approved as an artifact" });
      return;
    }
    res.json({
      policy: artifactPolicyOut(policy),
      artifact: artifactOut(artifact)
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Failed to resolve artifact";
    res.status(400).json({ detail });
  }
});

app.get("/api/threads/:threadId/artifacts/content", async (req: Request, res: Response) => {
  try {
    const currentUser = currentActorFromRequest(req);
    const threadId = String(req.params.threadId || "").trim();
    const query = artifactPathContentQuerySchema.parse({
      path: typeof req.query.path === "string" ? req.query.path : "",
      disposition: typeof req.query.disposition === "string" ? req.query.disposition : undefined,
      preview: typeof req.query.preview === "string" ? req.query.preview : undefined,
      offset: typeof req.query.offset === "string" ? req.query.offset : undefined,
      limit: typeof req.query.limit === "string" ? req.query.limit : undefined,
      search: typeof req.query.search === "string" ? req.query.search : undefined,
      sheet: typeof req.query.sheet === "string" ? req.query.sheet : undefined,
      row_offset: typeof req.query.row_offset === "string" ? req.query.row_offset : undefined,
      row_limit: typeof req.query.row_limit === "string" ? req.query.row_limit : undefined,
      column_offset: typeof req.query.column_offset === "string" ? req.query.column_offset : undefined,
      column_limit: typeof req.query.column_limit === "string" ? req.query.column_limit : undefined
    });
    await sendThreadArtifactContent({
      currentUser,
      threadId,
      filePath: query.path,
      disposition: query.disposition,
      preview: query.preview,
      previewQuery: query,
      enforcePortalSecurityDomain: true,
      req,
      res
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Failed to read artifact";
    if (!res.headersSent) res.status(400).json({ detail });
  }
});

app.get("/api/threads/:threadId/visualizations/content", async (req: Request, res: Response) => {
  try {
    const currentUser = currentActorFromRequest(req);
    const threadId = String(req.params.threadId || "").trim();
    const query = inlineVisualizationContentQuerySchema.parse({
      file: typeof req.query.file === "string" ? req.query.file : ""
    });
    const [thread, policy] = await Promise.all([
      getPortalReadableThread(threadId, currentUser),
      resolveArtifactPolicyForActor(currentUser)
    ]);
    if (!thread) {
      res.status(404).json({ detail: "Thread does not exist" });
      return;
    }
    if (!policy.enabled || !policy.previewEnabled) {
      res.status(403).json({ detail: "Artifact preview is disabled" });
      return;
    }
    const workspacePath = trimOrUndefined(thread.workspace);
    if (!workspacePath) {
      res.status(404).json({ detail: "Thread workspace does not exist" });
      return;
    }
    await restoreThreadOffloadedFiles(workspacePath);
    const visualization = await loadInlineVisualization({
      workspacePath,
      fileName: query.file,
      maxFileBytes: policy.maxFileBytes,
      listArtifacts: () => threadArtifacts.listForThread(threadId)
    });
    const { buffer, fileName } = visualization;
    const blockedReason =
      buffer.length <= 2 * 1024 * 1024 ? detectSecretLikeContent(buffer) : undefined;
    if (blockedReason) {
      await resourceAccessLogs.record({
        organizationId: currentUser.organizationId,
        userId: currentUser.id,
        threadId,
        resourceType: "thread_artifact",
        resourceId: visualization.artifactId ?? `visualization:${fileName}`,
        actionType: "artifact.visualization_preview",
        resultStatus: "denied",
        metadata: { reason: blockedReason, visualization_source: visualization.source }
      });
      res.status(403).json({ detail: `Visualization preview is blocked: ${blockedReason}` });
      return;
    }
    await resourceAccessLogs.record({
      organizationId: currentUser.organizationId,
      userId: currentUser.id,
      threadId,
      resourceType: "thread_artifact",
      resourceId: visualization.artifactId ?? `visualization:${fileName}`,
      actionType: "artifact.visualization_preview",
      resultStatus: "success",
      metadata: { protected_visualization_path: true, visualization_source: visualization.source }
    });
    res.setHeader("Cache-Control", "private, max-age=60");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(fileName)}`);
    res.type("text/html; charset=utf-8");
    res.status(200).send(buffer);
  } catch (error) {
    const status = error instanceof InlineVisualizationArtifactError ? error.status : 400;
    const detail = error instanceof Error ? error.message : "Failed to read visualization";
    res.status(status).json({ detail });
  }
});

app.get("/api/threads/:threadId/artifacts/:artifactId/content", async (req: Request, res: Response) => {
  try {
    const currentUser = currentActorFromRequest(req);
    const threadId = String(req.params.threadId || "").trim();
    const artifactId = String(req.params.artifactId || "").trim();
    const query = artifactContentQuerySchema.parse({
      disposition: typeof req.query.disposition === "string" ? req.query.disposition : undefined
    });
    await sendThreadArtifactContent({
      currentUser,
      threadId,
      artifactId,
      disposition: query.disposition,
      enforcePortalSecurityDomain: true,
      req,
      res
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Failed to read artifact";
    if (!res.headersSent) res.status(400).json({ detail });
  }
});

app.post("/api/session", async (req: Request, res: Response) => {
  try {
    const currentUser = currentActorFromRequest(req);
    const securityDomainId = await portalSecurityDomainIdForActor(currentUser);
    const input = createSessionSchema.parse(req.body || {});
    const existingId = (input.session_id || "").trim();
    if (existingId) {
      const existing = await sessions.getOwned(existingId, currentUser.id, currentUser.organizationId);
      if (existing) {
        let existingForComparison = existing;
        let hasLiveRuntime = false;
        if (liveRuntimeThreads.has(existing.sessionId)) {
          hasLiveRuntime = true;
        } else {
          hasLiveRuntime = Boolean(await restoreLiveRuntimeThread(existing));
          if (hasLiveRuntime) {
            existingForComparison = await sessions.peek(existing.sessionId) ?? existing;
          }
        }
        let runtimeCapabilitiesCurrent = await sessionRuntimeCapabilitiesAreCurrent(
          existingForComparison,
          currentUser.id
        );
        const hasSessionPatch = Boolean(
          input.model ||
          input.reasoning_effort ||
          input.knowledge_set_ids ||
          input.codex_run_config
        );
        if (hasLiveRuntime && !hasSessionPatch && !runtimeCapabilitiesCurrent) {
          const refreshed = await refreshLiveRuntimeThread(existingForComparison);
          if (refreshed) {
            existingForComparison = refreshed;
            runtimeCapabilitiesCurrent = await sessionRuntimeCapabilitiesAreCurrent(existingForComparison, currentUser.id);
          }
        }
        if (!hasLiveRuntime) {
          await sessions.remove(existing.sessionId);
          liveRuntimeThreads.delete(existing.sessionId);
        } else if (
          hasSessionPatch ||
          !runtimeCapabilitiesCurrent
        ) {
          const nextSourceCodexRunConfig = withoutInternalRuntimeMetadata(
            input.codex_run_config ?? existingForComparison.codexRunConfig
          );
          const modeHint =
            modeIdFromRunConfig(nextSourceCodexRunConfig) ?? modeIdFromRunConfig(existingForComparison.codexRunConfig);

          let workspace = existingForComparison.workspace;
          let modeId = modeHint;
          let runtimeProfile: PortalRuntimeOptionRunProfile | undefined;
          if (existingForComparison.threadId) {
            const selection = await resolveModeSelection({
              currentUser,
              modeHint
            });
            modeId = selection.modeId;
            runtimeProfile = selection.runtimeProfile;
            const ownedThread = await getPortalOwnedThread(existingForComparison.threadId, currentUser);
            if (!ownedThread) throw new Error("Thread does not exist");
            const existingWorkspace = trimOrUndefined(ownedThread.workspace) || trimOrUndefined(workspace);
            const scopedWorkspace = userAgentWorkspacePathForSelection({
              currentUser,
              selection,
              securityDomainId,
              threadId: ownedThread.id
            });
            const legacyScopedWorkspace = userAgentWorkspacePathForSelection({
              currentUser,
              selection,
              securityDomainId
            });
            workspace =
              ownedThread.securityDomainId &&
              existingWorkspace &&
              path.resolve(existingWorkspace) !== path.resolve(legacyScopedWorkspace) &&
              path.basename(path.resolve(existingWorkspace)) !==
                `thread-${sanitizePathSegment(ownedThread.id, "thread")}`
                ? legacyScopedWorkspace
                : existingWorkspace || scopedWorkspace;
            if (
              ownedThread.securityDomainId &&
              existingWorkspace &&
              path.resolve(existingWorkspace) !== path.resolve(workspace)
            ) {
              const existingStat = await fs.stat(existingWorkspace).catch(() => undefined);
              if (existingStat?.isDirectory()) {
                await fs.mkdir(workspace, { recursive: true });
                await fs.cp(existingWorkspace, workspace, { recursive: true, force: false, errorOnExist: false });
              }
            }
            await fs.mkdir(workspace, { recursive: true });
            if (ownedThread && trimOrUndefined(ownedThread.workspace) !== workspace) {
              await threads.update(existingForComparison.threadId, { workspace });
            }
          } else if (input.codex_run_config || !workspace || !modeId) {
            const allocated = await allocateUserAgentWorkspacePath({
              currentUser,
              modeHint,
              securityDomainId
            });
            workspace = allocated.workspacePath;
            modeId = allocated.modeId;
            runtimeProfile = allocated.runtimeProfile;
          }

          if (!modeId || !runtimeProfile) {
            const fallback = await resolveModeSelection({
              currentUser,
              modeHint: undefined
            });
            modeId = fallback.modeId;
            runtimeProfile = fallback.runtimeProfile;
          }

          if (modeId && workspace) {
            await applyWorkspaceAgentsMdForMode(modeId, workspace);
          }

          const enabledSkills = await resolveEnabledSkillsForMode({
            currentUser,
            modeId,
            codexRunConfig: nextSourceCodexRunConfig
          });
          const normalizedSourceCodexRunConfig = withExternalRunProfileBoundaries(
            withRunConfigEnabledSkillSelection(
              withRunConfigMode(nextSourceCodexRunConfig, modeId),
              enabledSkills
            ),
            currentUser,
            runtimeProfile
          );
          const nextCodexRunConfig = await resolveKnowledgeSetRunConfig({
            currentUser,
            workspacePath: workspace,
            knowledgeSetIds: input.knowledge_set_ids,
            codexRunConfig: normalizedSourceCodexRunConfig
          });
          const runtimeCodexRunConfig =
            existingForComparison.threadId && trimOrUndefined(workspace)
              ? ensureThreadUploadDirsInRunConfig(nextCodexRunConfig, existingForComparison.threadId, workspace)
              : nextCodexRunConfig;
          const materializedCodexHome = await materializeUserAgentCodexHomeForRunConfig({
            currentUser,
            modeId,
            codexRunConfig: runtimeCodexRunConfig
          });
          if (existingForComparison.threadId && trimOrUndefined(workspace)) {
            await fs.mkdir(getThreadWorkspaceUploadDir(workspace, existingForComparison.threadId), { recursive: true });
          }
          await assertChatAllowsNewSession({
            currentUser,
            model: (input.model || existingForComparison.model).trim(),
            sessionId: existingForComparison.sessionId,
            threadId: existingForComparison.threadId ?? undefined,
            featureType: "chat"
          });
          const runtimeLaunch = await resolveRuntimeLaunchConfig({
            userId: currentUser.id,
            workspace,
            codexRunConfig: materializedCodexHome.codexRunConfig
          });
          const providerSnapshot = await resolveProviderSnapshot({
            existingSnapshot: existingForComparison.providerSnapshot,
            fallbackToLocalAuth: !existingForComparison.providerSnapshot
          });
          const sessionRuntime = createRuntimeForProviderSnapshot(providerSnapshot, {
            configOverrides: runtimeLaunch.configOverrides,
            envOverrides: {
              ...(runtimeLaunch.envOverrides ?? {}),
              CODEX_HOME: materializedCodexHome.codexHome
            }
          });
          const updated = await replaceLiveRuntimeSession({
            runtime: sessionRuntime,
            liveRuntimeThreads,
            sessionId: existingForComparison.sessionId,
            threadId: existingForComparison.threadId,
            model: (input.model || existingForComparison.model).trim(),
            reasoningEffort: input.reasoning_effort || existingForComparison.reasoningEffort,
            workspace,
            codexRunConfig: runtimeLaunch.codexRunConfig,
            persist: async (payload) =>
              sessions.update(existingId, {
                model: payload.model,
                reasoningEffort: payload.reasoningEffort,
                workspace: payload.workspace,
                codexRunConfig: payload.codexRunConfig,
                codexThreadId: payload.codexThreadId,
                providerSnapshot
              })
          });
          res.json(sessionOut(updated));
          return;
        } else {
          res.json(sessionOut(existingForComparison));
          return;
        }
      }
    }

    const modeHint = modeIdFromRunConfig(input.codex_run_config);
    const allocated = await allocateUserAgentWorkspacePath({
      currentUser,
      modeHint,
      securityDomainId
    });
    const sessionOptions = await resolveSessionOptions(
      {
        model: input.model,
        reasoning_effort: input.reasoning_effort,
        knowledge_set_ids: input.knowledge_set_ids,
        codex_run_config: input.codex_run_config
      },
      currentUser,
      allocated.workspacePath,
      allocated.modeId,
      allocated.runtimeProfile
    );
    await assertChatAllowsNewSession({
      currentUser,
      model: sessionOptions.model,
      featureType: "chat"
    });
    const created = await createSession(sessionOptions);
    res.json(sessionOut(created));
  } catch (error) {
    res.status(statusCodeForSessionAccessError(error)).json(payloadForSessionAccessError(error, "Failed to create session"));
  }
});

app.get(
  "/public-api/thread-shares/:token",
  createExternalWebSurfaceGate(externalWebAccess),
  requireCurrentUser,
  requireCurrentOrganization,
  requireInternalOrganizationMember,
  async (req: Request, res: Response) => {
    try {
      const token = String(req.params.token || "").trim();
      const share = await threadPublicShares.getActiveByToken(token);
      if (!share) {
        res.status(404).json({ detail: "Public link does not exist or has expired" });
        return;
      }
      if (!(await threads.get(share.threadId, req.currentOrganization!.id))) {
        res.status(404).json({ detail: "Public link does not exist or has expired" });
        return;
      }
      const resolvedShare = await resolveThreadPublicShareSnapshotForRead(share);
      const userDisplayName = await resolveThreadPublicShareUserDisplayName(share.createdByUserId);
      res.setHeader("Cache-Control", "private, no-store");
      res.json({
        share: threadPublicShareOut({
          ...resolvedShare,
          userDisplayName
        })
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Failed to read public link";
      res.status(400).json({ detail });
    }
  }
);

app.get(
  "/public-api/thread-shares/:token/files/content",
  createExternalWebSurfaceGate(externalWebAccess),
  requireCurrentUser,
  requireCurrentOrganization,
  requireInternalOrganizationMember,
  async (req: Request, res: Response) => {
    try {
      const token = String(req.params.token || "").trim();
      const rawPath = trimOrUndefined(typeof req.query.path === "string" ? req.query.path : undefined);
      if (!token || !rawPath) {
        res.status(400).json({ detail: "Token and path are required" });
        return;
      }

      const requestedPath = path.resolve(rawPath);
      if (!isPublicShareKnowledgeImagePath(requestedPath)) {
        res.status(400).json({ detail: "Only shared knowledge-set images are supported" });
        return;
      }

      const share = await threadPublicShares.getActiveByToken(token);
      if (!share) {
        res.status(404).json({ detail: "Public link does not exist or has expired" });
        return;
      }
      if (!(await threads.get(share.threadId, req.currentOrganization!.id))) {
        res.status(404).json({ detail: "Public link does not exist or has expired" });
        return;
      }

      const resolvedShare = await resolveThreadPublicShareSnapshotForRead(share);
      const allowedImagePaths = collectKnowledgeImagePathsFromSnapshot(resolvedShare.snapshot);
      if (!allowedImagePaths.has(requestedPath)) {
        res.status(403).json({ detail: "This image is not part of the public share" });
        return;
      }

      const stat = await fs.stat(requestedPath).catch(() => null);
      if (!stat || !stat.isFile()) {
        res.status(404).json({ detail: "File does not exist" });
        return;
      }

      const fileName = path.basename(requestedPath);
      const fileBuffer = await fs.readFile(requestedPath);
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(fileName)}`);
      res.type(path.extname(fileName) || "application/octet-stream");
      res.status(200).send(fileBuffer);
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Failed to read public share image";
      res.status(400).json({ detail });
    }
  }
);

app.get("/api/threads", async (req: Request, res: Response) => {
  const currentUser = currentActorFromRequest(req);
  const securityDomainId = await portalSecurityDomainIdForActor(currentUser);
  await portalWorkspaces.ensureWorkspace({
    userId: currentUser.id,
    organizationId: currentUser.organizationId,
    securityDomainId
  });
  const list = await threads.listForUserInSecurityDomain(
    currentUser.id,
    currentUser.organizationId,
    securityDomainId ?? null,
    true
  );
  const requestedFolderId = typeof req.query.folder_id === "string" ? req.query.folder_id.trim() : "";
  const filtered = requestedFolderId ? list.filter((thread) => thread.workspaceFolderId === requestedFolderId) : list;
  const readStates = await threadReadStates.listForUserThreadIds(
    currentUser.id,
    filtered.map((thread) => thread.id)
  );
  res.json({
    threads: filtered.map((thread) =>
      threadOut(thread, {
        hasUnreadCompletion: hasUnreadAssistantCompletion(thread, readStates.get(thread.id)?.lastReadAt),
        brand: req.publicBrand
      })
    )
  });
});

app.get("/api/threads/running", async (req: Request, res: Response) => {
  const currentUser = currentActorFromRequest(req);
  const result = await activePortalThreadIdsForActor(currentUser);
  if (!result.available) {
    res.status(503).json({ detail: "Running thread status is temporarily unavailable" });
    return;
  }
  res.setHeader("Cache-Control", "no-store");
  // The open task's last message, so a page notices what another device or tab added and
  // reloads the timeline (it is the same conversation everywhere).
  const activeThreadId = typeof req.query.thread_id === "string" ? req.query.thread_id.trim() : "";
  const activeThread = activeThreadId
    ? await Promise.all([
        threads.getOwnedHead(activeThreadId, currentUser.id, currentUser.organizationId),
        portalSecurityDomainIdForActor(currentUser)
      ])
        .then(([head, securityDomainId]) =>
          head && trimOrUndefined(head.securityDomainId ?? undefined) === trimOrUndefined(securityDomainId) ? head : undefined
        )
        .catch(() => undefined)
    : undefined;
  // send_protocol keeps tabs still running a pre-53a0a882 bundle on the single-request send;
  // without it they fall back to the removed 3-step endpoints until they auto-reload.
  res.json({
    thread_ids: Array.from(result.threadIds),
    send_protocol: 2,
    ...(activeThread ? { active_thread: { id: activeThread.id, head_id: activeThread.headId ?? null } } : {})
  });
});

/** A thread the caller already created with this client-chosen id; another owner's id is a conflict. */
async function reusablePortalThread(threadId: string, currentUser: CurrentActor): Promise<ThreadRecord | undefined> {
  if (!(await threads.get(threadId))) return undefined;
  const owned = await getPortalOwnedThread(threadId, currentUser);
  if (!owned) throw Object.assign(new Error("Thread id is already in use"), { code: "THREAD_ID_CONFLICT" });
  return owned;
}

/**
 * Creates a portal thread. A client-chosen `id` makes it idempotent, so the single send
 * request (and its silent retries) can create the thread together with the first message.
 */
async function createPortalThreadForActor(
  currentUser: CurrentActor,
  input: z.infer<typeof createThreadSchema>,
  timing: RuntimeStartupTimer
): Promise<{ thread: ThreadRecord; session?: SessionRecord; created: boolean; modeId?: string }> {
  const requestedThreadId = input.id?.trim();
  if (requestedThreadId) {
    const reused = await reusablePortalThread(requestedThreadId, currentUser);
    if (reused) return { thread: reused, created: false };
  }
  const threadId = requestedThreadId ?? randomUUID().replace(/-/g, "");
  timing.updateContext({ threadId });
  const securityDomainId = await timing.time("create_thread.resolve_security_domain", () =>
    portalSecurityDomainIdForActor(currentUser)
  );
  const workspaceScope = await timing.time("create_thread.resolve_user_workspace", () =>
    portalWorkspaces.resolveTaskScope({
      actor: {
        userId: currentUser.id,
        organizationId: currentUser.organizationId,
        securityDomainId
      },
      folderId: input.folder_id ?? undefined,
      fallbackToHistory: true
    })
  );
  if (workspaceScope.fellBackFromFolderId) {
    console.warn(
      `[portal-thread-folder-fallback] ${JSON.stringify({
        user_id: currentUser.id,
        organization_id: currentUser.organizationId,
        requested_folder_id: workspaceScope.fellBackFromFolderId,
        history_folder_id: workspaceScope.folderId
      })}`
    );
  }
  const modeHint = modeIdFromRunConfig(input.codex_run_config);
  const allocated = await timing.time("create_thread.allocate_workspace", () =>
    allocateUserAgentWorkspacePath({
      currentUser,
      modeHint,
      securityDomainId,
      threadId
    }),
    { modeHint }
  );
  const options = await timing.time("create_thread.resolve_session_options", () =>
    resolveSessionOptions(
      {
        model: input.model,
        reasoning_effort: input.reasoning_effort,
        knowledge_set_ids: input.knowledge_set_ids,
        codex_run_config: input.codex_run_config
      },
      currentUser,
      allocated.workspacePath,
      allocated.modeId,
      allocated.runtimeProfile,
      timing
    )
  );
  timing.updateContext({ model: options.model });
  await timing.time("create_thread.assert_chat_access", () =>
    assertChatAllowsNewSession({
      currentUser,
      model: options.model,
      featureType: "chat"
    })
  );
  const shouldStartSession = input.start_session !== false;
  if (shouldStartSession) {
    await timing.time("create_thread.check_deploy_drain", () =>
      assertDeploymentAllowsRuntimeStart(getDeploymentDrainReason)
    );
  }
  let createdThread: ThreadRecord;
  try {
    createdThread = await timing.time("create_thread.persist_thread", () =>
      threads.create({
        id: threadId,
        organizationId: currentUser.organizationId,
        userId: currentUser.id,
        securityDomainId,
        userWorkspaceId: workspaceScope.workspaceId,
        workspaceFolderId: workspaceScope.folderId,
        channel: "portal",
        title: input.title?.trim() || undefined,
        externalId: input.external_id?.trim() || undefined,
        model: options.model,
        reasoningEffort: options.reasoningEffort,
        workspace: options.workspace,
        codexRunConfig: options.codexRunConfig
      })
    );
  } catch (error) {
    // A retried send can race its first attempt; the client-chosen id makes the second one a no-op.
    const reused = requestedThreadId ? await reusablePortalThread(requestedThreadId, currentUser) : undefined;
    if (reused) return { thread: reused, created: false };
    throw error;
  }
  if (input.local_root_id) await bindLocalRoot(db, currentUser.id, createdThread.id, input.local_root_id);
  const session = shouldStartSession
    ? await timing.time("create_thread.create_session", () =>
        createSession(options, createdThread.id, timing)
      )
    : undefined;
  if (session) {
    timing.updateContext({ sessionId: session.sessionId });
  } else {
    timing.mark("create_thread.defer_session_start");
  }
  const updated = session
    ? (await timing.time("create_thread.reload_thread", () =>
        threads.get(createdThread.id, currentUser.organizationId)
      )) ?? createdThread
    : createdThread;
  return { thread: updated, session, created: true, modeId: allocated.modeId };
}

app.post("/api/threads", async (req: Request, res: Response) => {
  const timing = createRuntimeStartupTimer({
    traceId: randomUUID(),
    source: "portal",
    operation: "create_thread",
    route: "POST /api/threads"
  });
  try {
    timing.mark("request_received");
    const currentUser = currentActorFromRequest(req);
    timing.updateContext({ organizationType: currentUser.organizationType });
    const input = createThreadSchema.parse(req.body || {});
    const result = await createPortalThreadForActor(currentUser, input, timing);
    res.json({
      thread: threadOut(result.thread, { brand: req.publicBrand }),
      session: result.session ? sessionOut(result.session) : null
    });
    timing.finish("success", { modeId: result.modeId, sessionStarted: Boolean(result.session), reused: !result.created });
  } catch (error) {
    timing.finish("error", { error: error instanceof Error ? error.message : String(error) });
    const status = statusCodeForSessionAccessError(error);
    const payload = payloadForSessionAccessError(error, "Failed to create thread");
    let actor: CurrentActor | undefined;
    try {
      actor = currentActorFromRequest(req);
    } catch {
      actor = undefined;
    }
    if (actor) {
      // No thread exists yet; the browser's local id ties the record to a later retry.
      const externalId = asRecord(req.body)?.external_id;
      void recordPortalSendFailure({
        userId: actor.id,
        organizationId: actor.organizationId,
        source: "server",
        stage: "thread_create",
        errorCode: errorCodeFromUnknown(error) ?? (typeof payload.code === "string" ? payload.code : undefined),
        httpStatus: status,
        detail: [
          typeof payload.detail === "string" ? payload.detail : undefined,
          error instanceof Error && error.message !== payload.detail ? error.message : undefined,
          typeof externalId === "string" ? `external_id=${externalId}` : undefined
        ].filter(Boolean).join(" | "),
        userAgent: req.get("user-agent")
      });
    }
    res.status(status).json(payload);
  }
});

app.get("/api/threads/:threadId", async (req: Request, res: Response) => {
  const currentUser = currentActorFromRequest(req);
  const thread = await getPortalReadableThread(String(req.params.threadId || "").trim(), currentUser);
  if (!thread) {
    res.status(404).json({ detail: "Thread does not exist" });
    return;
  }
  res.json({ thread: threadOut(thread, { brand: req.publicBrand }) });
});

app.post("/api/threads/:threadId/read", async (req: Request, res: Response) => {
  try {
    const currentUser = currentActorFromRequest(req);
    const threadId = String(req.params.threadId || "").trim();
    const thread = await getPortalOwnedThread(threadId, currentUser);
    if (!thread) {
      res.status(404).json({ detail: "Thread does not exist" });
      return;
    }
    const state = await threadReadStates.markRead(thread.id, currentUser.id);
    res.json({ ok: true, thread_id: thread.id, last_read_at: state.lastReadAt });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Failed to mark thread as read";
    res.status(400).json({ detail });
  }
});

app.patch("/api/threads/:threadId", async (req: Request, res: Response) => {
  try {
    const currentUser = currentActorFromRequest(req);
    const threadId = String(req.params.threadId || "").trim();
    const input = patchThreadSchema.parse(req.body || {});
    const existing = await getPortalOwnedThread(threadId, currentUser);
    if (!existing) {
      res.status(404).json({ detail: "Thread does not exist" });
      return;
    }

    const patch: Parameters<typeof threads.update>[1] = {};
    if (input.title !== undefined) patch.title = input.title;
    if (input.status !== undefined) patch.status = input.status;
    const nextModel = input.model !== undefined ? normalizeModel(input.model) : existing.model;
    if (input.model !== undefined) patch.model = nextModel;
    if (input.model !== undefined || input.reasoning_effort !== undefined) {
      patch.reasoningEffort = normalizeReasoningEffortForModel(
        nextModel,
        input.reasoning_effort ?? existing.reasoningEffort
      );
    }
    if (input.codex_run_config !== undefined) patch.codexRunConfig = input.codex_run_config;
    let updated = await threads.update(threadId, patch);
    if (input.folder_id !== undefined) {
      const securityDomainId = await portalSecurityDomainIdForActor(currentUser);
      if (input.folder_id === null) {
        const scope = await portalWorkspaces.resolveTaskScope({
          actor: {
            userId: currentUser.id,
            organizationId: currentUser.organizationId,
            securityDomainId
          }
        });
        updated = await threads.update(threadId, {
          userWorkspaceId: scope.workspaceId,
          workspaceFolderId: scope.folderId
        });
      } else {
        await portalWorkspaces.moveThread({
          actor: {
            userId: currentUser.id,
            organizationId: currentUser.organizationId,
            securityDomainId
          },
          threadId,
          folderId: input.folder_id
        });
        updated = (await threads.get(threadId, currentUser.organizationId)) ?? updated;
      }
    }
    res.json({ thread: threadOut(updated, { brand: req.publicBrand }) });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Failed to update thread";
    res.status(400).json({ detail });
  }
});

app.put("/api/threads/:threadId/skills", async (req: Request, res: Response) => {
  try {
    const currentUser = currentActorFromRequest(req);
    const threadId = String(req.params.threadId || "").trim();
    const input = updateThreadSkillsSchema.parse(req.body || {});
    const existing = await getPortalOwnedThread(threadId, currentUser);
    if (!existing) {
      res.status(404).json({ detail: "Thread does not exist" });
      return;
    }

    const runtimeOptions = await portalRuntimeOptions.resolve({
      organizationId: currentUser.organizationId,
      userId: currentUser.id,
      roleIds: roleIdsForActor(currentUser),
      departmentIds: await listDepartmentIdsForActor(currentUser),
      membershipType: currentUser.membershipType,
      audience: isExternalActor(currentUser) ? "external" : "internal"
    });
    const selectedMode = runtimeOptions.modes.find((mode) => mode.id === input.mode_id);
    if (!selectedMode) {
      res.status(400).json({ detail: "The selected agent mode is not available" });
      return;
    }

    const availableById = new Map(selectedMode.availableSkills.map((skill) => [skill.id, skill] as const));
    const selectedIds = Array.from(new Set(input.skill_ids));
    const unavailableIds = selectedIds.filter((skillId) => !availableById.has(skillId));
    if (unavailableIds.length > 0) {
      res.status(400).json({ detail: `Selected skills are not available: ${unavailableIds.join(", ")}` });
      return;
    }

    const enabledSkills: EnabledSkillSelection[] = selectedIds.map((skillId) => {
      const skill = availableById.get(skillId)!;
      return {
        id: skill.id,
        name: skill.name,
        managedSkillId: trimOrUndefined(skill.managedSkillId),
        sourcePath: trimOrUndefined(skill.sourcePath),
        activationPrompt: trimOrUndefined(skill.activationPrompt)
      };
    });
    const nextRunConfig = withRunConfigEnabledSkillSelection(
      withRunConfigMode(withoutInternalRuntimeMetadata(existing.codexRunConfig), selectedMode.id),
      enabledSkills
    );
    const updated = await threads.update(threadId, { codexRunConfig: nextRunConfig });
    res.json({ thread: threadOut(updated, { brand: req.publicBrand }) });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Failed to update thread skills";
    res.status(400).json({ detail });
  }
});

app.delete("/api/threads/:threadId", async (req: Request, res: Response) => {
  try {
    const currentUser = currentActorFromRequest(req);
    const threadId = String(req.params.threadId || "").trim();
    const deleteMode = resolveThreadDeleteMode({
      query: req.query as Record<string, unknown>,
      role: currentUser.role
    });
    if (deleteMode.mode === "forbidden") {
      res.status(403).json({ detail: deleteMode.detail });
      return;
    }

    const thread =
      deleteMode.mode === "hard"
        ? await threads.get(threadId, currentUser.organizationId)
        : await getPortalOwnedThread(threadId, currentUser);
    if (!thread) {
      res.status(404).json({ detail: "Thread does not exist" });
      return;
    }

    if (thread.sessionId) {
      await sessions.remove(thread.sessionId);
      liveRuntimeThreads.delete(thread.sessionId);
    }

    if (deleteMode.mode === "archive") {
      const updated = thread.status === "archived" ? thread : await threads.update(threadId, { status: "archived" });
      res.json({ ok: true, mode: "archived", thread: threadOut(updated, { brand: req.publicBrand }) });
      return;
    }

    const workspacePath = trimOrUndefined(thread.workspace);
    await threads.delete(threadId);
    if (workspacePath && shouldRemoveWorkspaceOnThreadHardDelete(threadId, workspacePath)) {
      await fs.rm(workspacePath, { recursive: true, force: true });
    }
    await fs.rm(getThreadUploadTempDir(threadId), { recursive: true, force: true });
    res.json({ ok: true, mode: "deleted" });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Failed to delete thread";
    res.status(400).json({ detail });
  }
});

app.get("/api/threads/:threadId/messages", async (req: Request, res: Response) => {
  try {
    const currentUser = currentActorFromRequest(req);
    const threadId = String(req.params.threadId || "").trim();
    const thread = await getPortalReadableThread(threadId, currentUser);
    if (!thread) {
      res.status(404).json({ detail: "Thread does not exist" });
      return;
    }
    const [repository, portalBrand] = await Promise.all([
      conversationRecords.getMessageRepository(threadId),
      publicBrands.getForOrganization(currentUser.organizationId)
    ]);
    res.json({
      head_id: repository.headId ?? null,
      messages: repository.messages.map((item) => ({
        parent_id: item.parentId,
        message: portalBrand
          ? applyBrandPolicyToUnknown(repairPortalAssistantCompletionStatus(item.message), portalBrand)
          : repairPortalAssistantCompletionStatus(item.message),
        run_config: item.runConfig,
        created_at: item.createdAt,
        updated_at: item.updatedAt
      })),
      feedback: thread.feedback.map(feedbackOut)
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Failed to read message history";
    res.status(400).json({ detail });
  }
});

app.get("/api/threads/:threadId/steer-events", async (req: Request, res: Response) => {
  try {
    const currentUser = currentActorFromRequest(req);
    const threadId = String(req.params.threadId || "").trim();
    const thread = await getPortalOwnedThread(threadId, currentUser);
    if (!thread) {
      res.status(404).json({ detail: "Thread does not exist" });
      return;
    }
    const events = await portalSteerEvents.listForThread(threadId);
    res.json({ steer_events: events.map(portalSteerEventOut) });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Failed to read steering history";
    res.status(400).json({ detail });
  }
});

/**
 * What a response running on this task has produced so far. A device or tab that does
 * not stream the run (the same user on another device, a reloaded page) polls it to
 * show the progress and the directions sent to it; the finished answer comes from the
 * history once the run ends.
 */
app.get("/api/threads/:threadId/live", async (req: Request, res: Response) => {
  try {
    const currentUser = currentActorFromRequest(req);
    const threadId = String(req.params.threadId || "").trim();
    const thread = await getPortalOwnedThread(threadId, currentUser);
    if (!thread) {
      res.status(404).json({ detail: "Thread does not exist" });
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    gcPortalActiveChatRuns();
    const sessionId = findPortalActiveChatRunSessionIdForThread(threadId, currentUser.id);
    const run = sessionId ? portalActiveChatRuns.get(sessionId) : undefined;
    const preflight = run
      ? undefined
      : [...portalPreflightChatRuns.values()].find(
          (candidate) =>
            candidate.threadId === threadId && candidate.userId === currentUser.id && !candidate.controller.signal.aborted
        );
    const local = run ?? preflight;
    if (!local) {
      const ownerPeer = await portalThreadRunOwnerPeer(req, threadId, currentUser.id);
      if (ownerPeer) {
        await forwardRequestToPeer(req, res, ownerPeer.url, chatInstanceId);
        return;
      }
      res.json({ running: false });
      return;
    }
    const userMessageId = trimOrUndefined(local.userMessageId);
    const [portalBrand, steerEvents] = await Promise.all([
      publicBrands.getForOrganization(currentUser.organizationId),
      userMessageId ? portalSteerEvents.listForThread(threadId) : Promise.resolve([])
    ]);
    const message = portalLiveAssistantMessage({
      id: portalLiveAssistantMessageId(local),
      runId: local.runId,
      acceptedAt: local.acceptedAt,
      partial: run ? safePortalPartialSnapshot(run.partialSnapshot) : undefined
    });
    res.json({
      running: true,
      run_id: local.runId,
      user_message_id: userMessageId ?? null,
      message: portalBrand ? applyBrandPolicyToUnknown(message, portalBrand) : message,
      steer_events: steerEvents
        .filter((event) => event.sourceUserMessageId === userMessageId)
        .map(portalSteerEventOut)
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Failed to read the running response";
    res.status(400).json({ detail });
  }
});

app.get("/api/threads/:threadId/public-share", requireInternalOrganizationMember, async (req: Request, res: Response) => {
  try {
    const currentUser = currentActorFromRequest(req);
    const threadId = String(req.params.threadId || "").trim();
    const thread = await getPortalOwnedThread(threadId, currentUser);
    if (!thread) {
      res.status(404).json({ detail: "Thread does not exist" });
      return;
    }
    const share = await threadPublicShares.getActiveForThread(threadId);
    res.json({
      share: share
        ? {
            id: share.id,
            title: share.title,
            selected_turn_count: share.selectedTurnCount,
            public_path: `/share/${encodeURIComponent(share.token)}`,
            expires_at: share.expiresAt,
            created_at: share.createdAt,
            updated_at: share.updatedAt
          }
        : null
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Failed to read public link status";
    res.status(400).json({ detail });
  }
});

app.post(
  "/api/threads/:threadId/public-share",
  requireInternalOrganizationMember,
  async (req: Request, res: Response) => {
    try {
      const currentUser = currentActorFromRequest(req);
      const profileUser = req.currentUser!;
      const threadId = String(req.params.threadId || "").trim();
      const thread = await getPortalOwnedThread(threadId, currentUser);
      if (!thread) {
        res.status(404).json({ detail: "Thread does not exist" });
        return;
      }
      if (thread.securityDomainId) {
        res.status(403).json({ detail: "保密域会话不能创建公开链接" });
        return;
      }

      const input = createThreadPublicShareSchema.parse(req.body || {});
      const repository = await conversationRecords.getMessageRepository(threadId);
      const built = buildThreadPublicShareSnapshot({
        thread,
        repository,
        selectedTurnIds: input.selected_turn_ids
      });
      const share = await threadPublicShares.createOrReplaceActiveForThread({
        threadId,
        token: createThreadPublicShareToken(),
        title: built.title,
        selectedTurnCount: built.selectedTurnCount,
        snapshot: built.snapshot,
        createdByUserId: currentUser.id,
        expiresAt: new Date(Date.now() + THREAD_PUBLIC_SHARE_TTL_MS)
      });
      const userDisplayName =
        trimOrUndefined(profileUser.displayName) ?? trimOrUndefined(profileUser.email) ?? undefined;

      res.json({
        share: threadPublicShareOut({
          ...share,
          userDisplayName
        })
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Failed to create public link";
      res.status(400).json({ detail });
    }
  }
);

app.delete(
  "/api/threads/:threadId/public-share",
  requireInternalOrganizationMember,
  async (req: Request, res: Response) => {
    try {
      const currentUser = currentActorFromRequest(req);
      const threadId = String(req.params.threadId || "").trim();
      const thread = await getPortalOwnedThread(threadId, currentUser);
      if (!thread) {
        res.status(404).json({ detail: "Thread does not exist" });
        return;
      }
      const revokedCount = await threadPublicShares.revokeActiveForThread({
        threadId,
        revokedByUserId: currentUser.id
      });
      res.json({ revoked: revokedCount > 0 });
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Failed to revoke public link";
      res.status(400).json({ detail });
    }
  }
);

function errorCodeFromUnknown(error: unknown): string | undefined {
  if (error instanceof z.ZodError) return "invalid_request";
  const code = asRecord(error)?.code;
  return typeof code === "string" && code ? code : undefined;
}

app.put("/api/threads/:threadId/messages", async (req: Request, res: Response) => {
  try {
    const currentUser = currentActorFromRequest(req);
    const threadId = String(req.params.threadId || "").trim();
    const thread = await getPortalOwnedThread(threadId, currentUser);
    if (!thread) {
      res.status(404).json({ detail: "Thread does not exist" });
      return;
    }
    const input = replaceMessagesSchema.parse(req.body || {});
    const current = await conversationRecords.getMessageRepository(threadId);
    const merged = mergePortalClientRepositoryReplacement({
      current,
      incoming: {
        headId: input.head_id ?? null,
        messages: input.messages.map((item) => ({
          parentId: item.parent_id ?? null,
          message: item.message,
          runConfig: item.run_config,
          createdAt: item.created_at,
          updatedAt: item.updated_at
        }))
      }
    });
    assertPortalMessageRepositoryIntegrity(merged.messages.map((item) => ({
      id: storedMessageId(item.message),
      role: storedMessageRole(item.message),
      parentId: item.parentId
    })));
    await conversationRecords.replaceMessages({
      threadId,
      headId: merged.headId ?? null,
      messages: merged.messages.map((item) => ({
        parentId: item.parentId ?? null,
        message: item.message,
        runConfig: item.runConfig,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt
      }))
    });
    res.json({ ok: true, assistant_messages_server_managed: true });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Failed to replace message history";
    res.status(400).json({ detail });
  }
});

app.post("/api/threads/:threadId/feedback", async (req: Request, res: Response) => {
  try {
    const currentUser = currentActorFromRequest(req);
    const threadId = String(req.params.threadId || "").trim();
    const thread = await getPortalOwnedThread(threadId, currentUser);
    if (!thread) {
      res.status(404).json({ detail: "Thread does not exist" });
      return;
    }
    const rawBody = asRecord(req.body) ?? {};
    const hasCommentInput = Object.prototype.hasOwnProperty.call(rawBody, "comment");
    const input = feedbackSchema.parse(req.body || {});
    const targetMessage = thread.messages.find((item) => storedMessageId(item.message) === input.message_id);
    if (!targetMessage || storedMessageRole(targetMessage.message) !== "assistant") {
      res.status(400).json({ detail: "Feedback target must be an assistant message in this thread" });
      return;
    }
    const feedback = await threads.addFeedback(threadId, {
      type: input.type,
      messageId: input.message_id,
      contentPreview: summarizeText(input.content_preview || ""),
      comment: input.type === "negative" && hasCommentInput ? summarizeText(input.comment || "", 1000) : undefined,
      userId: currentUser.id
    });
    if (input.type === "negative") {
      void customerExperienceIssues.reportNegativeConversationFeedback({
        organizationId: currentUser.organizationId,
        userId: currentUser.id,
        threadId,
        messageId: input.message_id,
        audience: recoveryAudienceForActor(currentUser),
        contentPreview: summarizeText(input.content_preview || ""),
        comment: input.type === "negative" && hasCommentInput ? summarizeText(input.comment || "", 1000) : undefined
      }).catch((error) => {
        console.warn("negative feedback experience issue report failed", {
          threadId,
          messageId: input.message_id,
          detail: error instanceof Error ? error.message : String(error)
        });
      });
    }
    res.json({ feedback: feedbackOut(feedback) });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Failed to submit feedback";
    res.status(400).json({ detail });
  }
});

app.post("/api/chat/cancel", async (req: Request, res: Response) => {
  try {
    const currentUser = currentActorFromRequest(req);
    const input = portalChatCancelSchema.parse(req.body || {});
    const cancelTraceId = randomUUID();
    if (input.client_cancel_source) {
      logPortalStreamLifecycle("user_clicked_stop", {
        cancel_trace_id: cancelTraceId,
        session_id: input.session_id,
        thread_id: input.thread_id,
        user_message_id: input.user_message_id,
        user_id: currentUser.id,
        organization_id: currentUser.organizationId,
        client_cancel_clicked_at: input.client_cancel_clicked_at,
        client_cancel_source: input.client_cancel_source
      });
    }
    logPortalStreamLifecycle("cancel_request_received", {
      cancel_trace_id: cancelTraceId,
      session_id: input.session_id,
      run_id: input.client_run_id,
      thread_id: input.thread_id,
      user_message_id: input.user_message_id,
      user_id: currentUser.id,
      organization_id: currentUser.organizationId,
      client_cancel_clicked_at: input.client_cancel_clicked_at,
      client_cancel_source: input.client_cancel_source
    });
    const threadSessionId =
      input.session_id || !input.thread_id
        ? undefined
        : findPortalActiveChatRunSessionIdForThread(input.thread_id, currentUser.id);
    const preflightRun = input.session_id || threadSessionId
      ? undefined
      : findPortalPreflightChatRun({ userId: currentUser.id, threadId: input.thread_id, runId: input.client_run_id });
    if (preflightRun) {
      // Still starting its session: the stream sees the abort and saves the stopped answer.
      preflightRun.controller.abort(new Error("portal_user_cancelled"));
      logPortalStreamLifecycle("cancel_matched_preflight_run", {
        cancel_trace_id: cancelTraceId,
        trace_id: preflightRun.traceId,
        run_id: preflightRun.runId,
        thread_id: preflightRun.threadId,
        user_message_id: preflightRun.userMessageId,
        user_id: currentUser.id,
        organization_id: currentUser.organizationId
      });
      res.json({ cancelled: true });
      return;
    }
    if (!input.session_id && !threadSessionId) {
      // Stopping a response this tab does not stream: it may run on the other chat slot.
      const ownerPeer = await portalThreadRunOwnerPeer(req, input.thread_id, currentUser.id);
      if (ownerPeer) {
        await forwardRequestToPeer(req, res, ownerPeer.url, chatInstanceId);
        return;
      }
    }
    const cancelSessionId = input.session_id ?? threadSessionId ?? "";
    const result = await cancelPortalActiveChatRun({
      sessionId: cancelSessionId,
      currentUser,
      threadId: input.thread_id,
      runId: input.client_run_id,
      userMessageId: input.user_message_id,
      cancelTraceId
    });
    logPortalStreamLifecycle("cancel_matched_active_run", {
      cancel_trace_id: cancelTraceId,
      trace_id: result.streamTraceId,
      run_id: result.runId ?? input.client_run_id,
      session_id: result.sessionId ?? input.session_id,
      thread_id: result.threadId ?? input.thread_id,
      user_message_id: result.userMessageId ?? input.user_message_id,
      user_id: currentUser.id,
      organization_id: currentUser.organizationId,
      cancelled: result.cancelled,
      active_run_found: result.activeRunFound,
      runtime_abort_requested: result.runtimeAbortRequested,
      match_reason: result.matchReason
    });
    res.json({ cancelled: result.cancelled });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Failed to cancel chat run";
    res.status(400).json({ detail });
  }
});

app.post("/api/chat/steer", async (req: Request, res: Response) => {
  let pendingEventId = "";
  try {
    const currentUser = currentActorFromRequest(req);
    const input = portalChatSteerSchema.parse(req.body || {});
    assertDirectChatMessageWithinLimit(input.message);

    const existingEvent = await portalSteerEvents.get(input.client_steer_id);
    if (existingEvent) {
      if (
        existingEvent.threadId !== input.thread_id ||
        existingEvent.organizationId !== currentUser.organizationId ||
        existingEvent.userId !== currentUser.id ||
        existingEvent.message !== input.message
      ) {
        res.status(409).json({ detail: "The steering event does not match this request." });
        return;
      }
      if (existingEvent.status === "accepted") {
        res.json({
          accepted: true,
          turn_id: existingEvent.turnId,
          steer_event: portalSteerEventOut(existingEvent)
        });
        return;
      }
    }

    if (!(await getPortalOwnedThread(input.thread_id, currentUser))) {
      res.status(404).json({ detail: "Thread does not exist" });
      return;
    }
    const steerSessionId =
      input.session_id ?? findPortalActiveChatRunSessionIdForThread(input.thread_id, currentUser.id);
    if (!steerSessionId) {
      // Steering a response this tab does not stream: it may run on the other chat slot.
      const ownerPeer = await portalThreadRunOwnerPeer(req, input.thread_id, currentUser.id);
      if (ownerPeer) {
        await forwardRequestToPeer(req, res, ownerPeer.url, chatInstanceId);
        return;
      }
      res.status(409).json({
        detail: "The current response is no longer running. Add this instruction to the queue instead.",
        code: "response_not_running"
      });
      return;
    }
    const initialPending = await portalSteerEvents.begin({
      id: input.client_steer_id,
      threadId: input.thread_id,
      organizationId: currentUser.organizationId,
      userId: currentUser.id,
      sessionId: steerSessionId,
      message: input.message,
      userInputRequestId: input.user_input_request_id
    });
    pendingEventId = initialPending.event.id;
    if (initialPending.alreadyAccepted) {
      pendingEventId = "";
      res.json({
        accepted: true,
        turn_id: initialPending.event.turnId,
        steer_event: portalSteerEventOut(initialPending.event)
      });
      return;
    }
    const rejectSteer = async (status: number, detail: string, errorCode: string) => {
      let failedEvent: PortalSteerEventRecord | undefined;
      try {
        failedEvent = await portalSteerEvents.markFailed(initialPending.event.id, errorCode);
      } catch (persistError) {
        console.warn("failed to persist rejected portal steer event", {
          steerEventId: initialPending.event.id,
          detail: persistError instanceof Error ? persistError.message : String(persistError)
        });
      }
      pendingEventId = "";
      res.status(status).json({
        detail,
        ...(failedEvent ? { steer_event: portalSteerEventOut(failedEvent) } : {})
      });
    };

    gcPortalActiveChatRuns();

    const activeRun = portalActiveChatRuns.get(steerSessionId);
    if (!activeRun || activeRun.controller.signal.aborted) {
      await rejectSteer(409, "The current response is no longer running. Add this instruction to the queue instead.", "response_not_running");
      return;
    }
    if (input.client_run_id && activeRun.runId !== input.client_run_id) {
      await rejectSteer(409, "The current response has changed. Add this instruction to the queue instead.", "run_mismatch");
      return;
    }
    if (activeRun.userId !== currentUser.id || activeRun.organizationId !== currentUser.organizationId) {
      await rejectSteer(403, "The active response does not belong to the current user.", "response_owner_mismatch");
      return;
    }

    const session =
      activeRun.session ??
      (await sessions.getOwned(steerSessionId, currentUser.id, currentUser.organizationId));
    if (!session) {
      await rejectSteer(404, "Session does not exist or has expired", "session_missing");
      return;
    }
    const boundThreadId = trimOrUndefined(session.threadId) ?? trimOrUndefined(activeRun.threadId);
    if (!boundThreadId || boundThreadId !== input.thread_id) {
      await rejectSteer(409, "Session does not match the requested thread. Refresh and try again.", "thread_mismatch");
      return;
    }
    const liveThread = liveRuntimeThreads.get(session.sessionId);
    if (!liveThread) {
      await rejectSteer(
        409,
        "The current response is no longer available for steering. Add this instruction to the queue instead.",
        "runtime_thread_missing"
      );
      return;
    }

    const pending = await portalSteerEvents.begin({
      id: input.client_steer_id,
      threadId: boundThreadId,
      organizationId: currentUser.organizationId,
      userId: currentUser.id,
      sessionId: session.sessionId,
      sourceUserMessageId: activeRun.userMessageId,
      message: input.message,
      userInputRequestId: input.user_input_request_id
    });
    pendingEventId = pending.event.id;
    if (pending.alreadyAccepted) {
      res.json({
        accepted: true,
        turn_id: pending.event.turnId,
        steer_event: portalSteerEventOut(pending.event)
      });
      return;
    }

    const turnId = await runtime.steerActiveTurn(liveThread, input.message);
    let acceptedEvent: PortalSteerEventRecord;
    try {
      acceptedEvent = await portalSteerEvents.markAccepted(pending.event.id, turnId);
    } catch (error) {
      console.error("failed to persist accepted portal steer event", {
        steerEventId: pending.event.id,
        threadId: boundThreadId,
        turnId,
        detail: error instanceof Error ? error.message : String(error)
      });
      const now = new Date().toISOString();
      acceptedEvent = {
        ...pending.event,
        turnId,
        status: "accepted",
        errorCode: undefined,
        resolvedAt: now,
        updatedAt: now
      };
    }
    pendingEventId = "";
    try {
      activeRun.onSteerAccepted?.(portalSteerEventOut(acceptedEvent));
    } catch {
      // The streaming client reads the direction from the history instead.
    }
    logPortalStreamLifecycle("active_turn_steered", {
      trace_id: activeRun.traceId,
      session_id: session.sessionId,
      thread_id: boundThreadId,
      turn_id: turnId,
      user_id: currentUser.id,
      organization_id: currentUser.organizationId,
      input_length: input.message.length,
      ...(input.user_input_request_id ? { user_input_request_id: input.user_input_request_id } : {})
    });
    res.json({
      accepted: true,
      turn_id: turnId,
      steer_event: portalSteerEventOut(acceptedEvent)
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Failed to steer the active response";
    if (pendingEventId) {
      try {
        await portalSteerEvents.markFailed(pendingEventId);
      } catch (persistError) {
        console.warn("failed to persist rejected portal steer event", {
          steerEventId: pendingEventId,
          detail: persistError instanceof Error ? persistError.message : String(persistError)
        });
      }
    }
    res.status(400).json({ detail });
  }
});

app.post("/api/chat/stream", async (req: Request, res: Response) => {
  const portalStreamTraceId = randomUUID();
  const portalRunAcceptedAt = new Date().toISOString();
  const timing = createRuntimeStartupTimer({
    traceId: portalStreamTraceId,
    source: "portal",
    operation: "chat_stream",
    route: "POST /api/chat/stream"
  });
  let timingFinished = false;
  const finishTiming = (status: "success" | "error", metadata?: Record<string, unknown>) => {
    if (timingFinished) return;
    timing.finish(status, metadata);
    timingFinished = true;
  };
  timing.mark("request_received");
  initSSE(res);
  const streamAbort = createSseAbortLifecycle(req, res);
  const sendTrackedSSE = (eventName: string, payload: unknown): boolean => {
    const sent = sendSSE(res, eventName, payload);
    if (sent) streamAbort.recordSentEvent(eventName);
    return sent;
  };
  const heartbeat = setInterval(() => sendTrackedSSE("ping", { now: new Date().toISOString() }), 15000);
  const explicitCancel = new AbortController();
  const systemInterrupt = new AbortController();
  // A transport disconnect is recoverable: keep the runtime turn alive so the
  // result can be persisted and the explicit cancel endpoint can still find it.
  const runAbort = mergeAbortSignals([explicitCancel.signal, systemInterrupt.signal]);
  let directInputLength: number | undefined;
  let unregisterPortalRun: (() => void) | undefined;
  let unregisterPortalPreflightRun: (() => void) | undefined;
  let portalRuntimeSession: SessionRecord | undefined;
  let portalRequestedSessionId: string | undefined;
  let portalRunId: string = portalStreamTraceId;
  let portalAssistantMessageId: string | undefined;
  let portalThreadId: string | undefined;
  let portalUserMessageId: string | undefined;
  let portalCurrentUserId: string | undefined;
  let portalCurrentOrganizationId: string | undefined;
  let portalCurrentActor: CurrentActor | undefined;
  let portalQuestionPreview: string | undefined;
  let portalLocale: string | undefined;
  let portalAssistantMessageWritten = false;
  let portalRuntimeStarted = false;
  let portalTurnUsageRecorded = false;
  let recordPortalTurnUsage:
    | ((usage: RuntimeUsageSnapshot, runtimeResultStatus?: "success" | "failed", error?: unknown) => Promise<void>)
    | undefined;
  let portalRuntimeFailure: string | undefined;
  let portalTurnFailure: string | undefined;
  let portalFailurePresentation: PortalFailurePresentation | undefined;
  let portalAutoRecoveryAttempted = false;
  let portalFinalAnswerStarted = false;
  let portalNonResumableSideEffectStarted = false;
  let portalFirstAttemptTurnStarted = false;
  let portalRecoveryCompletedEventSent = false;
  let portalLastRunAttempt = 1;
  let portalMaxRunAttempts = 2;
  let portalPartialSnapshot: (() => PortalPartialAssistantSnapshot) | undefined;
  const logPortalStream = (stage: string, details: Record<string, unknown> = {}) => {
    logPortalStreamLifecycle(stage, {
      trace_id: portalStreamTraceId,
      run_id: portalRunId,
      session_id: portalRuntimeSession?.sessionId ?? portalRequestedSessionId,
      thread_id: portalThreadId,
      user_message_id: portalUserMessageId,
      user_id: portalCurrentUserId,
      organization_id: portalCurrentOrganizationId,
      ...details
    });
  };

  try {
    const currentUser = currentActorFromRequest(req);
    portalCurrentActor = currentUser;
    portalCurrentUserId = currentUser.id;
    portalCurrentOrganizationId = currentUser.organizationId;
    timing.updateContext({ organizationType: currentUser.organizationType });
    const input = streamSchema.parse(req.body || {});
    portalRunId = input.client_run_id ?? portalStreamTraceId;
    portalAssistantMessageId = input.client_assistant_message_id;
    portalThreadId = input.thread_id;
    portalUserMessageId = input.client_user_message_id ?? input.user_message_id;
    portalQuestionPreview = input.display_message ?? input.message;
    portalLocale = input.portal_locale ?? req.header("accept-language") ?? undefined;
    const persistEarlyStreamFailure = async (failurePayload: ReturnType<typeof payloadForSessionAccessError>) => {
      if (!portalThreadId || !portalUserMessageId) return;
      const ownedThread = await getPortalOwnedThread(portalThreadId, currentUser);
      if (!ownedThread) return;
      await appendPortalPreflightFailedAssistant({
        threadId: portalThreadId,
        userMessageId: portalUserMessageId,
        runId: portalRunId,
        assistantMessageId: portalAssistantMessageId,
        acceptedAt: portalRunAcceptedAt,
        presentation: presentPortalFailure({
          payload: failurePayload,
          rawDetail: failurePayload.detail,
          locale: portalLocale
        })
      });
    };
    logPortalStream("stream_opened", {
      requested_thread_id: input.thread_id ?? input.new_thread?.id,
      lifecycle: streamAbort.snapshot()
    });
    directInputLength = input.message.length;
    assertDirectChatMessageWithinLimit(input.message);
    // One request: create the thread if needed, save the message and start the session here,
    // so the send either delivers the message or fails as a whole.
    const recordStreamSendFailure = (
      stage: "thread_create" | "message_save" | "session_start",
      error: unknown,
      failurePayload: { detail: string; code?: string },
      threadExists: boolean
    ) => {
      const rawDetail = error instanceof Error ? error.message : String(error);
      void recordPortalSendFailure({
        threadId: threadExists ? portalThreadId : undefined,
        userId: currentUser.id,
        organizationId: currentUser.organizationId,
        source: "server",
        stage,
        errorCode: errorCodeFromUnknown(error) ?? failurePayload.code,
        httpStatus: statusCodeForSessionAccessError(error),
        detail: [
          failurePayload.detail,
          rawDetail !== failurePayload.detail ? rawDetail : undefined,
          !threadExists && input.new_thread ? `thread_id=${input.new_thread.id}` : undefined,
          `trace_id=${portalStreamTraceId}`
        ].filter(Boolean).join(" | "),
        clientRunId: portalRunId,
        ...portalSendFailureMessageFields(input.user_message),
        userAgent: req.get("user-agent")
      });
    };
    const endWithError = (failurePayload: Record<string, unknown>, reason: string) => {
      sendTrackedSSE("error", failurePayload);
      finishTiming("error", { reason });
      res.end();
    };
    timing.mark("chat_stream.single_request");
    if (!input.client_run_id || !portalUserMessageId || (!input.thread_id && !input.new_thread)) {
      endWithError({ detail: "Invalid send request", code: "invalid_request", reason_code: "invalid_request" }, "invalid_request");
      return;
    }
    const singleUserMessageId = portalUserMessageId;
    let singleThread: ThreadRecord | undefined;
    let singleThreadCreated = false;
    try {
      if (input.thread_id) {
        singleThread = await timing.time("chat_stream.load_thread", () => getPortalOwnedThread(input.thread_id!, currentUser));
      }
      const newThread = input.new_thread;
      if (!singleThread && newThread && (!input.thread_id || input.thread_id === newThread.id)) {
        const created = await timing.time("chat_stream.create_thread", () =>
          createPortalThreadForActor(
            currentUser,
            {
              id: newThread.id,
              external_id: newThread.external_id,
              title: newThread.title,
              folder_id: newThread.folder_id,
              local_root_id: newThread.local_root_id,
              model: input.model,
              reasoning_effort: input.reasoning_effort,
              knowledge_set_ids: input.knowledge_set_ids,
              codex_run_config: newThread.codex_run_config ?? input.codex_run_config,
              start_session: false
            },
            timing
          )
        );
        singleThread = created.thread;
        singleThreadCreated = created.created;
      }
    } catch (error) {
      const failurePayload = payloadForSessionAccessError(error, "Failed to create thread", portalLocale);
      recordStreamSendFailure("thread_create", error, failurePayload, false);
      logPortalStream("send_thread_create_failed", { detail: failurePayload.detail, code: failurePayload.code });
      endWithError(failurePayload, "thread_create_failed");
      return;
    }
    if (!singleThread) {
      endWithError({ detail: "Thread does not exist", code: "PORTAL_THREAD_NOT_FOUND", reason_code: "thread_not_found" }, "thread_not_found");
      return;
    }
    const singleThreadId = singleThread.id;
    portalThreadId = singleThreadId;
    timing.updateContext({ threadId: singleThreadId });

    // A retry of a send that was already accepted (its response was lost on the way back)
    // must not run the turn twice; the browser follows the running or finished response instead.
    const duplicateRun = findPortalChatRunById(portalRunId, currentUser.id);
    const priorDelivery = duplicateRun
      ? undefined
      : await timing.time("chat_stream.check_prior_delivery", () =>
          portalTurnDeliveryForRun(singleThreadId, singleUserMessageId, portalRunId)
        );
    if (duplicateRun || priorDelivery) {
      const status = duplicateRun ? "running" : priorDelivery!.status;
      logPortalStream("duplicate_send_accepted", { status, lifecycle: streamAbort.snapshot() });
      sendTrackedSSE("accepted", {
        thread_id: singleThreadId,
        run_id: portalRunId,
        user_message_id: singleUserMessageId,
        duplicate: true,
        status
      });
      finishTiming("success", { duplicate: true, status });
      res.end();
      return;
    }

    const singleBlockingPeer = await portalThreadRunOwnerPeer(req, singleThreadId, currentUser.id);
    // The local check and registration run in the same tick so two requests cannot both pass.
    const singleBlockingRun = findBlockingPortalActiveChatRun("", currentUser.id, singleThreadId, portalRunId);
    if (singleBlockingRun || singleBlockingPeer) {
      // Nothing is saved: the client keeps the message and offers queue/steer.
      logPortalStream("rejected_while_response_running", {
        active_run_id: singleBlockingRun?.runId,
        active_trace_id: singleBlockingRun?.traceId,
        active_peer: singleBlockingPeer?.url,
        lifecycle: streamAbort.snapshot()
      });
      endWithError({
        detail: "The previous response is still running. Your message was kept so you can queue it or send it as guidance.",
        code: PORTAL_RUN_ACTIVE_ERROR_CODE,
        reason_code: "response_still_running",
        active_run_id: singleBlockingRun?.runId,
        thread_id: singleBlockingRun?.threadId ?? singleThreadId
      }, "response_still_running");
      return;
    }
    unregisterPortalPreflightRun = registerPortalPreflightChatRun({
      runId: portalRunId,
      userId: currentUser.id,
      organizationId: currentUser.organizationId,
      controller: explicitCancel,
      systemInterrupt,
      threadId: singleThreadId,
      userMessageId: singleUserMessageId,
      traceId: portalStreamTraceId,
      assistantMessageId: portalAssistantMessageId,
      acceptedAt: portalRunAcceptedAt
    });

    try {
      portalUserMessageId = await timing.time("chat_stream.persist_user_message", () =>
        ensurePortalStreamUserMessage({
          threadId: singleThreadId,
          userMessageId: singleUserMessageId,
          parentId: input.parent_id ?? null,
          userMessage: input.user_message,
          displayText: input.display_message ?? input.message
        })
      );
    } catch (error) {
      const failurePayload = payloadForSessionAccessError(error, "Failed to save your message", portalLocale);
      recordStreamSendFailure("message_save", error, failurePayload, true);
      logPortalStream("send_message_save_failed", { detail: failurePayload.detail });
      endWithError(failurePayload, "message_save_failed");
      return;
    }
    sendTrackedSSE("accepted", {
      thread_id: singleThreadId,
      run_id: portalRunId,
      user_message_id: portalUserMessageId,
      accepted_at: portalRunAcceptedAt,
      ...(input.new_thread ? { thread: threadOut(singleThread, { brand: req.publicBrand }) } : {})
    });
    timing.mark("chat_stream.accepted_sent");
    logPortalStream("send_accepted", {
      thread_created: singleThreadCreated,
      lifecycle: streamAbort.snapshot()
    });

    let singleSession: SessionRecord;
    try {
      await timing.time("chat_stream.check_deploy_drain", () =>
        assertDeploymentAllowsRuntimeStart(getDeploymentDrainReason)
      );
      singleSession = await ensureThreadSession(
        currentUser,
        singleThreadId,
        {
          model: input.model,
          reasoning_effort: input.reasoning_effort,
          knowledge_set_ids: input.knowledge_set_ids,
          selected_skill_ids: input.selected_skill_ids,
          codex_run_config: input.codex_run_config,
          allow_mode_change: input.allow_mode_change
        },
        timing,
        true
      );
    } catch (error) {
      const failurePayload = payloadForSessionAccessError(error, "Failed to ensure thread session", portalLocale);
      logPortalStream("send_session_start_failed", {
        detail: failurePayload.detail,
        cancelled: explicitCancel.signal.aborted
      });
      if (!explicitCancel.signal.aborted) {
        recordStreamSendFailure("session_start", error, failurePayload, true);
        await persistEarlyStreamFailure(failurePayload).catch((persistError) => {
          console.warn("portal preflight failure persistence failed", {
            threadId: singleThreadId,
            userMessageId: portalUserMessageId,
            detail: persistError instanceof Error ? persistError.message : String(persistError)
          });
        });
        sendTrackedSSE("error", failurePayload);
      }
      finishTiming("error", { reason: "session_start_failed" });
      res.end();
      return;
    }
    const requestedSessionId = singleSession.sessionId;
    sendTrackedSSE("session", {
      session_id: singleSession.sessionId,
      thread_id: singleThreadId,
      model: singleSession.model,
      reasoning_effort: singleSession.reasoningEffort
    });
    if (explicitCancel.signal.aborted) {
      // Stopped while the session started: the finally block saves the stopped answer.
      portalRuntimeSession = singleSession;
      throw new Error("portal_user_cancelled");
    }
    portalRequestedSessionId = requestedSessionId;
    timing.updateContext({ sessionId: requestedSessionId, threadId: input.thread_id ?? portalThreadId });
    const drainReason = await timing.time("chat_stream.check_deploy_drain", () => getDeploymentDrainReason());
    if (drainReason) {
      const failurePayload = {
        detail: drainReason,
        code: DEPLOYMENT_DRAIN_ERROR_CODE,
        reason_code: "deployment_drain"
      };
      await persistEarlyStreamFailure(failurePayload);
      sendTrackedSSE("error", failurePayload);
      finishTiming("error", { reason: "deployment_drain" });
      res.end();
      return;
    }
    let session = await timing.time("chat_stream.load_session", () =>
      sessions.getOwned(requestedSessionId, currentUser.id, currentUser.organizationId)
    );
    if (session?.threadId && !(await getPortalOwnedThread(session.threadId, currentUser))) {
      session = undefined;
    }
    timing.updateContext({
      sessionId: session?.sessionId,
      threadId: session?.threadId ?? input.thread_id,
      model: session?.model
    });
    let liveThread = session ? liveRuntimeThreads.get(session.sessionId) : undefined;
    timing.mark(liveThread ? "chat_stream.live_runtime_cache_hit" : "chat_stream.live_runtime_cache_miss", {
      hasSession: Boolean(session)
    });
    if (!liveThread && session) {
      liveThread = await timing.time("chat_stream.restore_live_runtime", () =>
        restoreLiveRuntimeThread(session, timing)
      );
    }
    if (!session || !liveThread) {
      if (session?.sessionId) {
        await timing.time("chat_stream.remove_invalid_session", () => sessions.remove(session.sessionId));
        liveRuntimeThreads.delete(session.sessionId);
      }
      const failurePayload = {
        detail: "Session does not exist or has expired",
        code: "PORTAL_SESSION_EXPIRED",
        reason_code: "session_missing_or_expired"
      };
      await persistEarlyStreamFailure(failurePayload);
      sendTrackedSSE("error", failurePayload);
      finishTiming("error", { reason: "session_missing_or_expired" });
      res.end();
      return;
    }
    const ensuredLiveThread = liveThread;
    let currentSession: SessionRecord = session;
    portalRuntimeSession = currentSession;
    const requestedThreadId = String(input.thread_id || "").trim();
    if (requestedThreadId) {
      const boundThreadId = String(currentSession.threadId || "").trim();
      if (!boundThreadId) {
        const failurePayload = {
          detail: "Session is not bound to a thread. Refresh and try again.",
          code: "PORTAL_SESSION_NOT_BOUND",
          reason_code: "session_not_bound_to_thread"
        };
        await persistEarlyStreamFailure(failurePayload);
        sendTrackedSSE("error", failurePayload);
        finishTiming("error", { reason: "session_not_bound_to_thread" });
        res.end();
        return;
      }
      if (boundThreadId !== requestedThreadId) {
        const failurePayload = {
          detail: "Session does not match the requested thread. Please try again.",
          code: "PORTAL_SESSION_THREAD_MISMATCH",
          reason_code: "session_thread_mismatch"
        };
        await persistEarlyStreamFailure(failurePayload);
        sendTrackedSSE("error", failurePayload);
        finishTiming("error", { reason: "session_thread_mismatch" });
        res.end();
        return;
      }
    }
    portalThreadId = currentSession.threadId ?? requestedThreadId;
    const blockingPeer = await portalThreadRunOwnerPeer(req, portalThreadId, currentUser.id);
    // The local check and registration run in the same tick so two requests cannot both pass.
    const blockingRun = findBlockingPortalActiveChatRun(currentSession.sessionId, currentUser.id, portalThreadId, portalRunId);
    if (blockingRun || blockingPeer) {
      // The user message is not persisted: the client keeps it and offers queue/steer.
      logPortalStream("rejected_while_response_running", {
        active_run_id: blockingRun?.runId,
        active_trace_id: blockingRun?.traceId,
        active_age_ms: blockingRun ? Date.now() - blockingRun.createdAt : undefined,
        active_peer: blockingPeer?.url,
        lifecycle: streamAbort.snapshot()
      });
      sendTrackedSSE("error", {
        detail: "The previous response is still running. Your message was kept so you can queue it or send it as guidance.",
        code: PORTAL_RUN_ACTIVE_ERROR_CODE,
        reason_code: "response_still_running",
        active_run_id: blockingRun?.runId,
        thread_id: blockingRun?.threadId ?? portalThreadId
      });
      finishTiming("error", { reason: "response_still_running" });
      res.end();
      return;
    }
    unregisterPortalRun = registerPortalActiveChatRun({
      sessionId: currentSession.sessionId,
      runId: portalRunId,
      userId: currentUser.id,
      organizationId: currentUser.organizationId,
      controller: explicitCancel,
      systemInterrupt,
      threadId: portalThreadId,
      traceId: portalStreamTraceId,
      assistantMessageId: portalAssistantMessageId,
      acceptedAt: portalRunAcceptedAt
    });
    // Same tick as the registration above, so the run is never missing from the registries.
    unregisterPortalPreflightRun?.();
    unregisterPortalPreflightRun = undefined;
    attachPortalActiveChatRun({
      sessionId: currentSession.sessionId,
      userId: currentUser.id,
      session: currentSession,
      threadId: portalThreadId,
      assistantMessageId: portalAssistantMessageId,
      // A direction sent from another device or tab shows up here too.
      onSteerAccepted: (event) => {
        sendTrackedSSE("steer_event", { steer_event: event });
      }
    });

    // Each streamed turn is a new costly action. Gate it before execution without
    // terminating any turn that is already in flight.
    await timing.time("chat_stream.assert_chat_access", () =>
      assertChatAllowsNewSession({
        currentUser,
        model: currentSession.model,
        threadId: currentSession.threadId ?? undefined,
        sessionId: currentSession.sessionId,
        featureType: "chat"
      })
    );
    if (!currentSession.threadId) {
      const failurePayload = {
        detail: "Session is not bound to a thread. Refresh and try again.",
        code: "PORTAL_SESSION_NOT_BOUND",
        reason_code: "session_not_bound_to_thread"
      };
      await persistEarlyStreamFailure(failurePayload);
      sendTrackedSSE("error", failurePayload);
      finishTiming("error", { reason: "session_not_bound_to_thread" });
      res.end();
      return;
    }
    const persistedPortalUserMessageId = await timing.time("chat_stream.persist_user_message", () =>
      ensurePortalStreamUserMessage({
        threadId: currentSession.threadId!,
        userMessageId: input.client_user_message_id ?? input.user_message_id,
        parentId: input.parent_id ?? null,
        userMessage: input.user_message,
        displayText: input.display_message ?? input.message,
        sessionId: currentSession.sessionId
      })
    );
    portalUserMessageId = persistedPortalUserMessageId;
    // Same lookup the runtime uses to inject local_computer, so the recorded location is
    // where this turn actually runs (switching is blocked while a task is running).
    const portalLocalWorkspace = localWorkspaceSnapshot(
      await localBindingForWorkspace(db, currentUser.id, currentSession.workspace ?? undefined).catch(() => null)
    );
    const deliveryClaim = await timing.time("chat_stream.claim_turn_delivery", () =>
      conversationRecords.claimTurnDelivery({
        threadId: currentSession.threadId!,
        userMessageId: persistedPortalUserMessageId,
        runId: portalRunId,
        channel: "portal",
        acceptedAt: portalRunAcceptedAt,
        executionLocation: portalLocalWorkspace ?? { mode: "cloud" }
      })
    );
    if (deliveryClaim.outcome === "superseded") {
      throw new Error("Portal turn was superseded before runtime start");
    }
    if (deliveryClaim.outcome === "already_claimed") {
      // The same run id was already delivered (a resent request): never run the turn twice.
      logPortalStream("duplicate_run_ignored", { lifecycle: streamAbort.snapshot() });
      sendTrackedSSE("accepted", {
        thread_id: currentSession.threadId,
        run_id: portalRunId,
        user_message_id: persistedPortalUserMessageId,
        duplicate: true,
        status: "running"
      });
      finishTiming("success", { duplicate: true });
      return;
    }
    await timing.time("chat_stream.enqueue_security_review", async () => {
      try {
        await conversationSecurityReview.enqueuePortalTurn({
          organizationId: currentUser.organizationId,
          userId: currentUser.id,
          threadId: currentSession.threadId!,
          userMessageId: persistedPortalUserMessageId,
          audience: isExternalActor(currentUser) ? "external" : "internal"
        });
      } catch (error) {
        console.warn("conversation security review enqueue failed", {
          threadId: currentSession.threadId,
          userMessageId: persistedPortalUserMessageId,
          detail: error instanceof Error ? error.message : String(error)
        });
      }
    });
    attachPortalActiveChatRun({
      sessionId: currentSession.sessionId,
      userId: currentUser.id,
      session: currentSession,
      threadId: currentSession.threadId,
      userMessageId: persistedPortalUserMessageId
    });

    sendTrackedSSE("meta", {
      session_id: currentSession.sessionId,
      run_id: portalRunId,
      thread_id: currentSession.threadId,
      user_message_id: persistedPortalUserMessageId,
      model: currentSession.model,
      reasoning_effort: currentSession.reasoningEffort,
      workspace: currentSession.workspace,
      started_at: new Date().toISOString()
    });
    timing.mark("chat_stream.meta_sent");

    const artifactScanStartedAt = new Date(Date.now() - 2000);
    const runtimeFileChanges: RuntimeFileChange[] = [];
    const portalRunProjection = new CodexRunProjection({ captureUserInputRequests: true, localWorkspace: portalLocalWorkspace });
    const portalPartialAnswer = new PortalPartialAnswerCollector();
    // Upstream model waits are recorded for admins only; the portal display is unchanged.
    const portalUpstreamWaits = new UpstreamWaitTracker();
    let firstCodexEventSeen = false;
    const portalThread = await timing.time("chat_stream.load_bound_thread", () =>
      getPortalOwnedThread(currentSession.threadId!, currentUser)
    );
    if (!portalThread) {
      throw new Error("Thread does not exist");
    }
    const agentModeId = modeIdFromRunConfig(currentSession.codexRunConfig) ?? modeIdFromRunConfig(portalThread.codexRunConfig);
    const selectedSkillIds =
      input.selected_skill_ids ??
      enabledSkillSelectionsFromRunConfig(portalThread.codexRunConfig).map((skill) => skill.id);
    const turnSkills = agentModeId
      ? await timing.time("chat_stream.resolve_turn_skills", () =>
          resolveSelectedSkillIdsForMode({
            currentUser,
            modeId: agentModeId,
            skillIds: selectedSkillIds
          })
        )
      : [];
    const turnRunConfig = withRunConfigEnabledSkillSelection(currentSession.codexRunConfig, turnSkills);
    const turnSkillInputs = await timing.time("chat_stream.resolve_turn_skill_inputs", () =>
      resolvePortalTurnSkillInputs(turnSkills)
    );
    const instructionReadObserver = new CodexInstructionReadObserver({ selectedSkills: turnSkillInputs });
    // The memory chip marks only turns where Codex really looked something up in its memory.
    const memoryReadObserver = new CodexMemoryReadObserver({ codexHome: codexHomeFromRunConfig(currentSession.codexRunConfig) });
    // Per-turn only (not in the run config), so Live Cards never changes runtime fingerprints.
    const publishedPortalSettings = await timing.time("chat_stream.resolve_live_cards", async () =>
      (await systemSettings.getCurrentPublished())?.payload ?? createDefaultSystemSettingsPayload()
    );
    const liveCardsHints = portalA2uiRuntimeHints(
      { ...currentUser, email: req.currentUser?.email },
      publishedPortalSettings.liveCards ?? createDefaultSystemSettingsPayload().liveCards
    );
    const localComputerHints = await timing.time("chat_stream.resolve_local_computer_hint", () =>
      portalLocalComputerHints(db, {
        userId: currentUser.id,
        email: req.currentUser?.email,
        threadId: portalThread.id,
        host: req.get("host"),
        visibility: publishedPortalSettings.localBridgeVisibility ?? createDefaultSystemSettingsPayload().localBridgeVisibility
      })
    );
    const portalTurnHints = [...liveCardsHints, ...localComputerHints];
    const baseRuntimeMessage = withExplicitSkillMentions(
      withSkillActivationPrompts(input.message, turnRunConfig, portalTurnHints),
      turnSkills
    );
    const portalBrand = await timing.time("chat_stream.resolve_public_brand", () =>
      publicBrands.getForOrganization(currentUser.organizationId)
    );
    portalPartialSnapshot = createPortalPartialSnapshot({
      projection: portalRunProjection,
      answer: portalPartialAnswer,
      instructionReadPart: () => instructionReadObserver.contentPart(),
      memoryReadPart: () => memoryReadObserver.contentPart(),
      answerProtected: Boolean(portalBrand?.outputProtectionEnabled)
    });
    attachPortalActiveChatRun({
      sessionId: currentSession.sessionId,
      userId: currentUser.id,
      partialSnapshot: portalPartialSnapshot
    });
    const policyPrompt = portalBrand ? brandRuntimePolicyPrompt(portalBrand) : "";
    const runtimeMessage = policyPrompt
      ? `${policyPrompt}\n\nCustomer request:\n${baseRuntimeMessage}`
      : baseRuntimeMessage;
    timing.mark("chat_stream.runtime_prompt_prepared", {
      inputLength: input.message.length,
      runtimePromptLength: runtimeMessage.length,
      skillActivationPromptApplied: runtimeMessage !== input.message,
      a2uiRendererAnnounced: liveCardsHints.length > 0,
      localComputerAnnounced: localComputerHints.length > 0,
      selectedSkillCount: turnSkills.length,
      explicitSkillInputCount: turnSkillInputs.length
    });
    const enterpriseRunContext = await timing.time("chat_stream.resolve_enterprise_context", () =>
      enterpriseContext.resolveForRun({
        channel: "portal",
        userId: currentUser.id,
        agentModeId
      }),
      { agentModeId }
    );
    timing.mark("chat_stream.runtime_stream_starting", {
      hasEnterpriseContext: Boolean(enterpriseRunContext),
      hasCodexThreadId: Boolean(currentSession.codexThreadId)
    });
    portalRuntimeStarted = true;
    recordPortalTurnUsage = async (usage, runtimeResultStatus = "success", error) => {
      portalTurnUsageRecorded = true;
      const failureKind = runtimeResultStatus === "failed" ? classifyUpstreamTransientError(error) : undefined;
      const resultStatus = usageResultStatusForTurn(runtimeResultStatus, explicitCancel.signal);
      const departmentIdSnapshot =
        trimOrUndefined(currentUser.organizationType) === "internal"
          ? await departmentMemberships.getPreferredDepartmentIdForUser(currentUser.id)
          : undefined;
      const codexThreadId = usage.codexThreadId ?? currentSession.codexThreadId;
      await usageRecorder.recordCodexUsage({
        organizationId: currentUser.organizationId,
        userId: currentUser.id,
        departmentIdSnapshot,
        threadId: currentSession.threadId ?? undefined,
        sessionId: currentSession.sessionId,
        model: currentSession.model,
        featureType: "chat",
        provider: currentSession.providerSnapshot?.kind ?? "chatgpt",
        usage,
        codexThreadId,
        resultStatus,
        metadata: {
          source: "chat_stream",
          autoRecoveryAttempt: portalLastRunAttempt,
          ...(failureKind ? { upstreamFailureKind: failureKind } : {}),
          ...upstreamWaitUsageMetadata(portalUpstreamWaits)
        }
      });
    };
    const runPortalRuntimeAttempt = async (attempt: number): Promise<void> => {
      portalLastRunAttempt = attempt;
      const attemptThread = liveRuntimeThreads.get(currentSession.sessionId) ?? ensuredLiveThread;
      const attemptPrompt = attempt > 1
        ? portalAutoRecoveryPrompt({
            originalPrompt: runtimeMessage,
            firstAttemptRuntimeEventSeen: portalFirstAttemptTurnStarted
          })
        : runtimeMessage;
      await codexExecution.streamFromRuntime({
        runtime,
        thread: attemptThread,
        prompt: attemptPrompt,
        workspace: currentSession.workspace,
        enterpriseContext: enterpriseRunContext,
        signal: runAbort.signal,
        turnOptions: {
          model: currentSession.model,
          reasoningEffort: currentSession.reasoningEffort,
          workspace: currentSession.workspace,
          codexRunConfig: stripInternalRunConfigMetadata(currentSession.codexRunConfig),
          skills: turnSkillInputs
        },
        memory: {
          channel: "portal",
          prompt: input.message,
          codexHome: codexHomeFromRunConfig(currentSession.codexRunConfig),
          codexThreadId: currentSession.codexThreadId,
          sessionId: currentSession.sessionId,
          threadId: currentSession.threadId ?? undefined,
          organizationId: currentUser.organizationId,
          userId: currentUser.id,
          model: currentSession.model,
          hasExternalContext: codexRunConfigHasExternalContext(currentSession.codexRunConfig),
          metadata: {
            route: "chat_stream",
            autoRecoveryAttempt: attempt
          }
        },
        onEvent(event) {
          const upstreamWait = portalUpstreamWaits.observe(event);
          if (upstreamWait) {
            logPortalStream("upstream_model_wait", { ...upstreamWait, lifecycle: streamAbort.snapshot() });
            return;
          }
          // Reading the Live Cards skill and validating cards are not steps the user asked for.
          if (isLiveCardsSkillRuntimeEvent(event)) return;
          const eventProjection = portalRunProjection.push(event);
          portalPartialAnswer.push(eventProjection);
          if (eventProjection.userInputRequest) {
            // Sent on its own channel so brand output protection never hides a question
            // the assistant is waiting on; the raw agent message is not forwarded below.
            sendTrackedSSE("user_input_request", {
              content_part: codexUserInputRequestToContentPart(eventProjection.userInputRequest)
            });
            logPortalStream("user_input_requested", {
              request_id: eventProjection.userInputRequest.id,
              question_count: eventProjection.userInputRequest.questions.length,
              lifecycle: streamAbort.snapshot()
            });
          }
          if (portalRuntimeEventIndicatesTurnStarted(event)) {
            portalFirstAttemptTurnStarted = true;
          }
          if (attempt > 1 && !portalRecoveryCompletedEventSent) {
            portalRecoveryCompletedEventSent = true;
            sendTrackedSSE("recovery", {
              status: "recovered",
              attempt,
              max_attempts: portalMaxRunAttempts
            });
          }
          if (portalRuntimeEventStartsFinalAnswer(event)) {
            portalFinalAnswerStarted = true;
          }
          if (portalRuntimeEventHasNonResumableSideEffect(event)) {
            portalNonResumableSideEffectStarted = true;
          }
          if (!firstCodexEventSeen) {
            firstCodexEventSeen = true;
            timing.mark("chat_stream.first_codex_event", { eventType: event.type });
            logPortalStream("first_codex_event", {
              runtime_event_type: event.type,
              lifecycle: streamAbort.snapshot()
            });
          }
          runtimeFileChanges.push(...extractRuntimeFileChanges(event));
          if (memoryReadObserver.push(event)) {
            sendTrackedSSE("memory_context", { content_part: memoryReadObserver.contentPart() });
          }
          const instructionReads = instructionReadObserver.push(event);
          if (instructionReads.length > 0) {
            sendTrackedSSE("instruction_reads", {
              content_part: instructionReadObserver.contentPart()
            });
          }
          const codexThreadId = extractCodexThreadIdFromRuntimeEvent(event);
          if (codexThreadId) {
            void persistSessionCodexThreadId(currentSession, codexThreadId).then((updated) => {
              currentSession = updated;
              portalRuntimeSession = updated;
              attachPortalActiveChatRun({
                sessionId: updated.sessionId,
                userId: currentUser.id,
                session: updated,
                threadId: updated.threadId ?? currentSession.threadId,
                userMessageId: persistedPortalUserMessageId
              });
            });
          }
          const protectedEvent = portalBrand ? sanitizeRuntimeEventForBrand(event, portalBrand) : event;
          if (
            !runtimeEventCarriesUserInputRequest(event) &&
            !(portalBrand?.outputProtectionEnabled && portalRuntimeEventStartsFinalAnswer(event))
          ) {
            sendTrackedSSE("codex", protectedEvent);
          }
        },
        async onDone(payload) {
          timing.mark("chat_stream.on_done_started");
          if (streamAbort.disconnected) {
            logPortalStream("task_completed_after_disconnect", {
              answer_length: payload.answer.length,
              runtime_file_change_count: runtimeFileChanges.length,
              lifecycle: streamAbort.snapshot()
            });
          }
          let serverPersistedAssistant = false;
          let artifacts: ThreadArtifactRecord[] = [];
          let artifactContentPart: Record<string, unknown> | undefined;
          try {
            artifacts = await timing.time("chat_stream.register_artifacts", () =>
              registerGeneratedArtifactsForSession({
                currentUser,
                session: currentSession,
                changes: runtimeFileChanges,
                answerText: payload.answer,
                changedAfter: artifactScanStartedAt,
                brand: portalBrand
              })
            );
            if (artifacts.length > 0) {
              const policy = await resolveArtifactPolicyForActor(currentUser);
              artifactContentPart = artifactContentPartForArtifacts(artifacts, policy);
              sendTrackedSSE("artifacts", {
                policy: artifactPolicyOut(policy),
                artifacts: artifacts.map(artifactOut),
                content_part: artifactContentPart
              });
            }
          } catch (error) {
            const detail = error instanceof Error ? error.message : String(error);
            console.warn("artifact registration failed", {
              sessionId: currentSession.sessionId,
              threadId: currentSession.threadId,
              detail
            });
            sendTrackedSSE("artifact_warning", { detail: "Generated files could not be registered for external preview" });
          }
          // When the turn ends on an "ask while working" question, the question card
          // already shows it; keep the body text from repeating the same question.
          const answerRepeatsQuestion = portalRunProjection
            .finalize()
            .userInputRequests.some((request) => sameNormalizedText(request.text, payload.answer));
          const resolvedAnswerText = resolveCompletedAssistantText({
            answerText: answerRepeatsQuestion ? "" : payload.answer,
            emptyAnswerText: answerRepeatsQuestion ? portalUserInputPendingText(portalLocale) : undefined,
            generatedArtifactCount: artifactContentPart ? artifacts.length : 0,
            locale: portalLocale
          });
          const completedAnswerText = portalBrand
            ? applyBrandTextPolicy(resolvedAnswerText, portalBrand)
            : resolvedAnswerText;
          if (currentSession.threadId) {
            const instructionReadContentPart = instructionReadObserver.contentPart();
            const finalizedProcess = portalRunProjection.finalize({ finalAnswer: completedAnswerText });
            const persistedContentParts = [
              memoryReadObserver.contentPart(),
              instructionReadContentPart,
              ...finalizedProcess.contentParts,
              artifactContentPart
            ]
              .filter((part): part is Record<string, unknown> => Boolean(part));
            serverPersistedAssistant = await timing.time("chat_stream.persist_assistant_message", () =>
              persistPortalAssistantMessageWithRetry({
                threadId: currentSession.threadId!,
                userMessageId: persistedPortalUserMessageId,
                sessionId: currentSession.sessionId,
                runId: portalRunId,
                assistantMessageId: portalAssistantMessageId,
                answerText: completedAnswerText,
                contentParts: persistedContentParts.length > 0 ? persistedContentParts : undefined,
                acceptedAt: portalRunAcceptedAt
              })
            );
            if (serverPersistedAssistant) {
              portalAssistantMessageWritten = true;
              markPortalActiveChatRunAssistantWritten({
                sessionId: currentSession.sessionId,
                userId: currentUser.id
              });
            }
          }
          streamAbort.markSettled();
          sendTrackedSSE("done", {
            session_id: currentSession.sessionId,
            run_id: portalRunId,
            answer: completedAnswerText,
            server_persisted: serverPersistedAssistant,
            completed_at: new Date().toISOString()
          });
          timing.mark("chat_stream.done_sent");
          finishTiming("success", { firstCodexEventSeen });
        },
        recordUsage: (usage, runtimeResultStatus, error) => recordPortalTurnUsage!(usage, runtimeResultStatus, error),
        onTelemetryError(error) {
          const detail = error instanceof Error ? error.message : String(error);
          console.warn("usage telemetry ingestion failed", {
            sessionId: currentSession.sessionId,
            detail
          });
        }
      });
    };

    let portalConnectionRecoveryAttempted = false;
    let portalUpstreamRetries = 0;
    for (let attempt = 1; ; attempt += 1) {
      try {
        await runPortalRuntimeAttempt(attempt);
        if (attempt > 1) {
          portalRuntimeFailure = undefined;
          portalTurnFailure = undefined;
          logPortalStream("auto_recovery_completed", {
            attempt,
            lifecycle: streamAbort.snapshot()
          });
        }
        break;
      } catch (error) {
        const plan = planPortalChatRetry({
          error,
          upstreamRetries: portalUpstreamRetries,
          connectionRecoveryAttempted: portalConnectionRecoveryAttempted,
          finalAnswerStarted: portalFinalAnswerStarted,
          nonResumableSideEffectStarted: portalNonResumableSideEffectStarted,
          aborted: explicitCancel.signal.aborted || systemInterrupt.signal.aborted
        });
        if (!plan) throw error;
        const { reason, delayMs, upstreamKind } = plan;
        if (reason === "upstream_busy") {
          // Codex's own retries for these are back-to-back; give the model service time to recover.
          portalUpstreamRetries += 1;
          portalMaxRunAttempts = Math.max(portalMaxRunAttempts, 1 + UPSTREAM_RETRY_DELAYS_MS.length);
        } else {
          portalConnectionRecoveryAttempted = true;
          portalMaxRunAttempts = Math.max(portalMaxRunAttempts, attempt + 1);
        }

        portalAutoRecoveryAttempted = true;
        portalRecoveryCompletedEventSent = false;
        portalRunProjection.reset();
        portalPartialAnswer.reset();
        runtimeFileChanges.length = 0;
        logPortalStream("auto_recovery_started", {
          attempt: attempt + 1,
          reason,
          upstream_kind: upstreamKind,
          delay_ms: delayMs,
          detail: runtimeErrorDetail(error).slice(0, 500),
          lifecycle: streamAbort.snapshot()
        });
        sendTrackedSSE("recovery", {
          status: "retrying",
          reason,
          attempt: attempt + 1,
          max_attempts: portalMaxRunAttempts,
          retry_in_ms: delayMs
        });
        if (!(await waitUnlessAborted(delayMs, [explicitCancel.signal, systemInterrupt.signal]))) throw error;
      }
    }
  } catch (error) {
    const interruptedBySystemUpdate = systemInterrupt.signal.aborted && !explicitCancel.signal.aborted;
    const detail = interruptedBySystemUpdate
      ? "Interrupted by a system update before the answer completed."
      : error instanceof Error ? error.message : String(error);
    // A system update interrupt is not a runtime fault: keep the partial
    // answer, offer retry, and leave the runtime session reusable.
    const failurePayload = interruptedBySystemUpdate
      ? { detail, code: "SYSTEM_UPDATE_INTERRUPTED", reason_code: "system_update" }
      : payloadForSessionAccessError(
          error,
          "Chat stream failed",
          portalLocale
        );
    portalFailurePresentation = presentPortalFailure({
      payload: failurePayload,
      rawDetail: detail,
      locale: portalLocale
    });
    if (portalUserMessageId && !explicitCancel.signal.aborted) {
      portalTurnFailure = detail;
    }
    if (portalRuntimeSession && portalRuntimeStarted && !explicitCancel.signal.aborted && !interruptedBySystemUpdate) {
      portalRuntimeFailure = detail;
    }
    const errorSent =
      !streamAbort.disconnected &&
      !explicitCancel.signal.aborted &&
      !res.writableEnded &&
      sendTrackedSSE(
        "error",
        {
          ...failurePayload,
          ...(portalAutoRecoveryAttempted ? { auto_recovery_attempted: true } : {})
        }
      );
    if (errorSent && portalRuntimeFailure) {
      reportVisibleConversationFailure({
        source: "portal_chat_stream",
        channel: "portal",
        organizationId: portalCurrentOrganizationId,
        userId: portalCurrentUserId,
        threadId: portalThreadId ?? portalRuntimeSession?.threadId,
        sessionId: portalRuntimeSession?.sessionId,
        userMessageId: portalUserMessageId,
        audience: recoveryAudienceForActor(portalCurrentActor),
        severity: "high",
        reasonCode: "runtime_error",
        title: "站内聊天回答失败",
        questionPreview: portalQuestionPreview,
        failureDetail: detail,
        metadata: {
          traceId: portalStreamTraceId,
          requestedSessionId: portalRequestedSessionId,
          runtimeStarted: portalRuntimeStarted,
          autoRecoveryAttempted: portalAutoRecoveryAttempted,
          runAttempt: portalLastRunAttempt,
          assistantMessageWritten: portalAssistantMessageWritten,
          deliveryStatus: streamAbort.disconnected ? "client_disconnected" : "open"
        }
      });
    }
    if (recordPortalTurnUsage && !portalTurnUsageRecorded) {
      void recordPortalTurnUsage(noModelUsageSnapshot(portalRuntimeSession?.codexThreadId), "failed", error).catch((telemetryError) => {
        console.warn("usage telemetry ingestion failed", {
          sessionId: portalRuntimeSession?.sessionId,
          detail: telemetryError instanceof Error ? telemetryError.message : String(telemetryError)
        });
      });
    }
    if (explicitCancel.signal.aborted) {
      logPortalStream("runtime_abort_effective", {
        scope: "agent_studio_stream",
        runtime_started: portalRuntimeStarted,
        assistant_message_written: portalAssistantMessageWritten,
        stream_disconnected: streamAbort.disconnected,
        disconnect_reason: streamAbort.reason,
        error: detail.slice(0, 500),
        lifecycle: streamAbort.snapshot()
      });
    }
    finishTiming("error", {
      error: detail,
      inputLength: directInputLength,
      autoRecoveryAttempted: portalAutoRecoveryAttempted,
      runAttempt: portalLastRunAttempt,
      deliveryStatus: streamAbort.disconnected ? "client_disconnected" : "open",
      disconnectReason: streamAbort.reason
    });
  } finally {
    const cancelled = explicitCancel.signal.aborted;
    const portalRuntimeSessionId = trimOrUndefined(portalRuntimeSession?.sessionId);
    if (cancelled && portalThreadId && portalUserMessageId && portalRuntimeSessionId && !portalAssistantMessageWritten) {
      await appendPortalStoppedAssistant({
        threadId: portalThreadId,
        userMessageId: portalUserMessageId,
        sessionId: portalRuntimeSessionId,
        runId: portalRunId,
        assistantMessageId: portalAssistantMessageId,
        reason: "explicit_cancel",
        acceptedAt: portalRunAcceptedAt,
        partial: safePortalPartialSnapshot(portalPartialSnapshot)
      }).catch((error) => {
        console.warn("portal chat failed to append stopped assistant", {
          threadId: portalThreadId,
          userMessageId: portalUserMessageId,
          sessionId: portalRuntimeSession?.sessionId,
          detail: error instanceof Error ? error.message : String(error)
        });
      });
    }
    if (!cancelled && portalTurnFailure && portalThreadId && portalUserMessageId && portalRuntimeSessionId && !portalAssistantMessageWritten) {
      await appendPortalFailedAssistant({
        threadId: portalThreadId,
        userMessageId: portalUserMessageId,
        sessionId: portalRuntimeSessionId,
        runId: portalRunId,
        assistantMessageId: portalAssistantMessageId,
        presentation: portalFailurePresentation ?? presentPortalFailure({
          payload: { detail: portalTurnFailure },
          rawDetail: portalTurnFailure,
          locale: portalLocale
        }),
        autoRecoveryAttempted: portalAutoRecoveryAttempted,
        acceptedAt: portalRunAcceptedAt,
        partial: safePortalPartialSnapshot(portalPartialSnapshot)
      }).catch((error) => {
        console.warn("portal chat failed to append failed assistant", {
          threadId: portalThreadId,
          userMessageId: portalUserMessageId,
          sessionId: portalRuntimeSession?.sessionId,
          detail: error instanceof Error ? error.message : String(error)
        });
      });
    }
    if (cancelled) {
      await retireLiveRuntimeSession(portalRuntimeSession, {
        status: "ended",
        reason: "portal explicit cancel",
        logLabel: "portal chat"
      });
    } else if (portalRuntimeFailure) {
      await retireLiveRuntimeSession(portalRuntimeSession, {
        status: "failed",
        reason: `portal runtime failure: ${portalRuntimeFailure}`,
        logLabel: "portal chat"
      });
    }
    if (streamAbort.lastEventName) {
      logPortalStream("last_sse_event_sent", {
        last_sse_event_sent: streamAbort.lastEventName,
        last_sse_event_sent_at: streamAbort.lastEventAt?.toISOString(),
        lifecycle: streamAbort.snapshot()
      });
    }
    logPortalStream("stream_closed", {
      cancelled,
      explicit_cancel_aborted: explicitCancel.signal.aborted,
      client_disconnected: streamAbort.disconnected,
      disconnect_reason: streamAbort.reason,
      runtime_started: portalRuntimeStarted,
      runtime_failure: portalRuntimeFailure ? portalRuntimeFailure.slice(0, 500) : undefined,
      auto_recovery_attempted: portalAutoRecoveryAttempted,
      run_attempt: portalLastRunAttempt,
      assistant_message_written: portalAssistantMessageWritten,
      last_sse_event_sent: streamAbort.lastEventName,
      last_sse_event_sent_at: streamAbort.lastEventAt?.toISOString(),
      lifecycle: streamAbort.snapshot()
    });
    unregisterPortalRun?.();
    unregisterPortalPreflightRun?.();
    runAbort.dispose();
    streamAbort.markSettled();
    streamAbort.dispose();
    clearInterval(heartbeat);
    if (!res.writableEnded) res.end();
  }
});

async function cleanupExpiredSessions() {
  const expiredSessionIds = await sessions.cleanupExpired();
  for (const sessionId of expiredSessionIds) {
    liveRuntimeThreads.delete(sessionId);
  }
}

if (runsChatService) {
  setInterval(() => {
    void cleanupExpiredSessions();
  }, 60_000).unref();
}

if (runsAdminService) {
  setInterval(() => {
    void billingService.runReminderSweep().catch((error) => {
      console.warn("billing reminder sweep failed", error instanceof Error ? error.message : String(error));
    });
  }, 60 * 60_000).unref();
  setInterval(() => {
    void portalWorkspaces.purgeExpiredTrash().catch((error) => {
      console.warn("workspace trash cleanup failed", error instanceof Error ? error.message : String(error));
    });
  }, 60 * 60_000).unref();
}

let chatShutdownStarted = false;

async function clearOwnChatSlotDrainFile(): Promise<void> {
  if (!chatSlot) return;
  const slotFile = deployDrainFilesForRole(appConfig.deployDrainFile, "chat", chatSlot)[1];
  if (slotFile) await fs.rm(slotFile, { force: true }).catch(() => undefined);
}

/**
 * Stops this chat instance. With interruptRemaining, in-flight runs end as
 * "interrupted by a system update" and keep their partial answer, so users can
 * retry instead of finding a turn that silently disappeared.
 */
async function shutdownChatInstance(input: { interruptRemaining: boolean; reason: string; exitCode: number }): Promise<void> {
  if (chatShutdownStarted) return;
  chatShutdownStarted = true;
  chatRetirement?.stop();
  const owned = ownedChatRuns();
  console.log("chat instance shutting down", {
    instance: chatInstanceId,
    reason: input.reason,
    interrupt_remaining: input.interruptRemaining,
    portal_runs: owned.portal_session.length,
    crest_runs: owned.crest_run.length,
    action_connector_runs: owned.action_connector_run.length
  });
  if (input.interruptRemaining) {
    const interruption = new Error("system_update_interrupted");
    for (const run of [...portalActiveChatRuns.values(), ...portalPreflightChatRuns.values()]) {
      if (!run.controller.signal.aborted) run.systemInterrupt?.abort(interruption);
    }
    for (const run of crestActiveChatRuns.values()) {
      if (!run.controller.signal.aborted) run.controller.abort(interruption);
    }
    for (const run of actionConnectorActiveRuns.values()) {
      if (!run.controller.signal.aborted) run.controller.abort(interruption);
    }
    // Proactive runs return to the queue when their lease expires.
    proactiveActionConnectors.stop();
    // Give interrupted turns time to persist their partial answer.
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline && (portalActiveChatRuns.size > 0 || portalPreflightChatRuns.size > 0 || crestActiveChatRuns.size > 0 || actionConnectorActiveRuns.size > 0)) {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  if (isAppServerRuntimeEnabled()) {
    await shutdownCodexAppServerRuntime(input.reason);
    await closeCodexThreadRuntimeLeasePool();
  }
  process.exit(input.exitCode);
}

if (runsChatService) {
  if (isAppServerRuntimeEnabled()) {
    process.once("exit", () => {
      void shutdownCodexAppServerRuntime("node process exiting");
      void closeCodexThreadRuntimeLeasePool();
    });
  }
  process.once("SIGTERM", () => {
    void shutdownChatInstance({ interruptRemaining: true, reason: "received SIGTERM", exitCode: 0 });
  });
  process.once("SIGINT", () => {
    void shutdownChatInstance({ interruptRemaining: true, reason: "received SIGINT", exitCode: 130 });
  });
}

/** A new slot prewarms only after the old one stopped taking traffic, so it never caches a thread the old slot is still advancing. */
async function prewarmAfterChatHandover(): Promise<void> {
  if (chatCluster.enabled) {
    const deadline = Date.now() + 30 * 60_000;
    while (Date.now() < deadline && (await chatCluster.readyPeer(0))) {
      await new Promise((resolve) => setTimeout(resolve, 5_000));
    }
  }
  const peerActiveThreads = new Set<string>();
  if (chatCluster.enabled) {
    for (const item of (await chatPeerThreadActivity()).items) {
      const threadId = threadIdOf(item);
      if (threadId) peerActiveThreads.add(threadId);
    }
  }
  await prewarmAppServerRuntimeSessions({ skipThreadIds: peerActiveThreads });
}

function startZendeskRecoveryLoop(): void {
  const recover = (reason: string) =>
    zendesk
      .recoverInterruptedProcessingRuns({ reprocess: true, olderThanMs: reason === "startup" ? 0 : 60_000 })
      .then((result) => {
        if (result.markedFailed > 0 || result.requeued > 0) {
          console.log("recovered interrupted Zendesk runs", { reason, ...result });
        }
      })
      .catch((error) => {
        console.warn("failed to recover interrupted Zendesk runs", error instanceof Error ? error.message : String(error));
      });
  void recover("startup");
  if (!chatCluster.enabled) return;
  // Runs owned by a slot that exited mid-run are picked up once it is gone.
  setInterval(() => {
    if (chatRetirement?.isRetiring()) return;
    void readDeploymentDrainFiles().then((drain) => (drain ? undefined : recover("periodic")));
  }, 2 * 60_000).unref();
}

async function bootstrap() {
  await db.$connect();
  if (chatSlot && chatCluster.enabled) {
    chatRetirement = new ChatRetirementController({
      cluster: chatCluster,
      readDrainReason: readDeploymentDrainFiles,
      busyCount: chatBusyCount,
      retireMaxMs: appConfig.chatCluster.retireMaxMs,
      onRetireStart: () => {
        // New conversations, queued work and DingTalk messages go to the new slot.
        dingtalkBotStream.stopReceiving();
        proactiveActionConnectors.pauseClaims();
        scheduledTasks.stop();
        notificationSubscriptions.stop();
      },
      onRetiringPoll: async () => {
        // Threads this slot is not running belong to the new slot now; release
        // their Codex writers so follow-up messages resume with full context.
        const runningSessions = new Set([...activeRuntimeTurns.values()].map((turn) => turn.sessionId).filter(Boolean));
        for (const sessionId of [...liveRuntimeThreads.keys()]) {
          if (!runningSessions.has(sessionId) && !portalActiveChatRuns.has(sessionId)) liveRuntimeThreads.delete(sessionId);
        }
        const released = await releaseIdleCodexThreadWriters("chat slot retiring");
        if (released.stoppedProcesses || released.unsubscribedThreads) {
          console.info("retiring chat slot released codex thread writers", released);
        }
      },
      onRetireCancel: async ({ handoverPaused }) => {
        // Serving again. A deploy abort clears the drain; when only the new slot went
        // away the drain stays (the controller does not reject work meanwhile) so this
        // slot retires again, releasing its thread writers, once that slot is back.
        if (!handoverPaused) await clearOwnChatSlotDrainFile();
        dingtalkBotStream.start();
        proactiveActionConnectors.resumeClaims();
        scheduledTasks.start();
        notificationSubscriptions.start();
      },
      exit: async (input) => {
        // A retired slot leaves no drain behind, so a later start (reboot) serves normally.
        await clearOwnChatSlotDrainFile();
        await shutdownChatInstance({ ...input, exitCode: CHAT_SLOT_RETIRED_EXIT_CODE });
      },
      logger: console
    });
  }
  if (runsChatService) {
    await proactiveActionConnectors.start();
  }
  if (runsAdminService) {
    await portalWorkspaces.purgeExpiredTrash().catch((error) => {
      console.warn("workspace trash cleanup failed", error instanceof Error ? error.message : String(error));
    });
    const legacyThreadOwnerId = await users.findLegacyImportOwnerId(appConfig.legacyThreadOwnerId);
    const imported = await importLegacyThreadsFromJson({
      filePath: appConfig.threadStoreFile,
      repository: threads,
      defaultUserId: legacyThreadOwnerId
    });
    if (imported.importedCount) {
      // eslint-disable-next-line no-console
      console.log(
        `imported ${imported.importedCount} legacy thread(s) from ${appConfig.threadStoreFile}${imported.archivedPath ? ` -> ${imported.archivedPath}` : ""}`
      );
    }
    startSharedRuntimeCleanupPolicySync();
    orgSyncScheduler.start();
    holidayCalendarSync.start();
    zendeskAiReviewEmailReminderScheduler.start();
    conversationSecurityReviewScheduler.start();
    if (process.env.NODE_ENV === "production") {
      codexQuotaSnapshotService.start();
    }
  }
  if (runsChatService) {
    dingtalkBotStream.start();
    scheduledTasks.start();
    notificationSubscriptions.start();
  }
  app.listen(appConfig.port, appConfig.host, () => {
    // eslint-disable-next-line no-console
    console.log(`agent-studio-api(${appConfig.serviceRole}) listening on http://${appConfig.host}:${appConfig.port}`);
  });
  if (runsChatService) {
    chatRetirement?.start();
    void prewarmAfterChatHandover().catch((error) => {
      console.warn("failed to prewarm app-server runtime sessions", error instanceof Error ? error.message : String(error));
    });
    startZendeskRecoveryLoop();
  }
}

bootstrap().catch((error) => {
  // eslint-disable-next-line no-console
  console.error("failed to bootstrap api", error);
  process.exit(1);
});
