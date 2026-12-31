import { PortalPresenceAuditView } from "./PortalPresenceAuditView";
import { SendFailureAuditView } from "./SendFailureAuditView";
import { Alert, Button, Empty, Input, InputNumber, Modal, Pagination, Select, Space, Spin, Tag, Typography, Badge, Tabs, Segmented } from "antd";
import { createPortal } from "react-dom";
import {
  Activity,
  Brain,
  Clock3,
  Folder,
  GitBranch,
  Gift,
  HardDrive,
  Mail,
  MessageCircleQuestion,
  MessageSquareText,
  Network,
  Package,
  Paperclip,
  RefreshCcw,
  Search,
  Sparkles,
  Star,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  UserRound
} from "lucide-react";
import { startTransition, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import type { UrlTransform } from "react-markdown";
import { useModelLabel } from "../../lib/use-model-labels";

import { formatAdminDateTime, formatListTimestamp, formatUsdAmount, plainTextPreview } from "../../lib/formatters";
import { openWarningConfirm } from "../../lib/warning-modal";
import { useAuth } from "../auth/AuthProvider";
import { ConversationSendFailures } from "./ConversationSendFailures";
import { ConversationUpstreamWaits } from "./ConversationUpstreamWaits";
import {
  currentWorkspaceSummary,
  localOperationStatusLabel,
  localOperationVerb,
  TranscriptExecutionLocationChip,
  TranscriptLocalEventRow,
  TranscriptLocalOperations
} from "./ConversationLocalActivity";
import {
  extractMermaidCodeFromPreChildren,
  MARKDOWN_REHYPE_PLUGINS,
  MARKDOWN_REMARK_PLUGINS,
  MarkdownMermaidBlock,
  MarkdownTable
} from "../markdown/markdown-rendering";
import { expandAssistantControlDirectives, stripAssistantControlDirectives } from "../markdown/control-directives";
import { A2uiBlock } from "../a2ui/A2uiBlock";
import type { A2uiImageResolver } from "../a2ui/a2ui-image-context";
import type { A2uiLinkProps } from "../a2ui/a2ui-link-context";
import { expandA2uiBlocks, extractA2uiCodeFromPreChildren } from "../a2ui/a2ui-markdown";
import { InlineVisualization, resolveInlineVisualizationFile } from "../inline-visualization/InlineVisualization";
import { parseCodexFileCitationHref, projectCodexFileCitations } from "../markdown/file-citations";
import { normalizeLatexDelimiters } from "../markdown/latex-delimiters";
import { ArtifactFileList } from "../artifacts/ArtifactFileList";
import { collectCodexFileChanges, type CodexFileChangeView } from "../artifacts/codex-file-changes";
import {
  fetchAdminApiAuditDetail,
  fetchAdminApiAuditList,
  fetchAdminAiResponseReviewList,
  fetchAdminConversationAuditDetail,
  fetchAdminConversationAuditList,
  fetchAdminConversationRecoveryDetail,
  fetchAdminConversationRecoveryList,
  fetchAdminProductFeedbackDetail,
  fetchAdminProductFeedbackList,
  grantAdminConversationRecoveryDays,
  hardDeleteAdminConversation,
  sendAdminConversationRecoveryEmail,
  updateAdminConversationRecoveryStatus,
  updateAdminProductFeedbackStatus
} from "./api";
import type {
  AdminApiAuditDeliveryFilter,
  AdminApiAuditDetailResponse,
  AdminApiAuditListResponse,
  AdminApiAuditRecord,
  AdminApiAuditResultFilter,
  AdminApiAuditSort,
  AdminAiResponseReviewFilter,
  AdminAiResponseReviewListResponse,
  AdminAiResponseReviewRecord,
  AdminConversationDetailResponse,
  AdminConversationChannelSummary,
  AdminConversationFeedback,
  AdminConversationFeedbackFilter,
  AdminConversationRecoveryCase,
  AdminConversationRecoveryDetailResponse,
  AdminConversationRecoveryListResponse,
  AdminConversationRecoveryPlan,
  AdminConversationRecoveryStatus,
  AdminConversationRecoveryStatusFilter,
  AdminConversationListResponse,
  AdminConversationAgentModeSummary,
  AdminConversationSort,
  AdminConversationSourceFilter,
  AdminConversationStatusFilter,
  AdminConversationSummary,
  AdminConversationTranscriptAttachment,
  AdminConversationTranscriptProcessRow,
  AdminConversationTranscriptMessage,
  AdminConversationTranscriptSteerEvent,
  AdminConversationTranscriptTurnOutcome,
  AdminConversationTranscriptUserInputRequest,
  AdminConversationUser,
  AdminProductFeedbackDetailResponse,
  AdminProductFeedbackListResponse,
  AdminProductFeedbackRecord,
  AdminProductFeedbackReplyResult,
  AdminProductFeedbackSort,
  AdminProductFeedbackStatus,
  AdminProductFeedbackStatusFilter,
  AdminProductFeedbackType,
  AdminProductFeedbackTypeFilter
} from "./types";
import { ProductFeedbackReplyModal } from "./ProductFeedbackReplyModal";
import {
  buildTranscriptProcessTimeline,
  layoutTranscript,
  type TranscriptTimelineRow
} from "./conversation-transcript-layout";

type AuditMode = "send_failures" | "portal_presence" | "conversations" | "api" | "product_feedback" | "ai_reviews" | "customer_recovery";
type TranscriptRoleFilter = "all" | AdminConversationTranscriptMessage["role"];
type RecoveryEmailTemplateLanguage = "zh" | "en";

type ConversationAuditHashState = {
  query: string;
  conversationId: string;
  mode: AuditMode;
};

const STATUS_OPTIONS: Array<{ value: AdminConversationStatusFilter; label: string }> = [
  { value: "all", label: "全部状态" },
  { value: "regular", label: "正常会话" },
  { value: "archived", label: "已归档" }
];

const FEEDBACK_OPTIONS: Array<{ value: AdminConversationFeedbackFilter; label: string }> = [
  { value: "all", label: "全部反馈" },
  { value: "with_feedback", label: "有反馈" },
  { value: "positive", label: "只看赞" },
  { value: "negative", label: "只看踩" },
  { value: "none", label: "无反馈" }
];

const SOURCE_OPTIONS: Array<{ value: AdminConversationSourceFilter; label: string }> = [
  { value: "all", label: "全部" },
  { value: "internal", label: "内部对话" },
  { value: "brand_employee", label: "品牌员工对话" },
  { value: "external", label: "外部客户对话" },
  { value: "zendesk", label: "Zendesk" },
  { value: "dingtalk", label: "钉钉" },
  { value: "action_connector", label: "Action Connector" }
];

const SORT_OPTIONS: Array<{ value: AdminConversationSort; label: string }> = [
  { value: "updated_desc", label: "最近更新" },
  { value: "created_desc", label: "最近创建" }
];

const AI_REVIEW_FILTER_OPTIONS: Array<{ value: AdminAiResponseReviewFilter; label: string }> = [
  { value: "all", label: "全部任务" },
  { value: "unreviewed", label: "未评分" },
  { value: "overdue_unreviewed", label: "逾期未评分" },
  { value: "submitted", label: "已评分" },
  { value: "low_score", label: "低分任务 <=3" },
  { value: "critical_low_score", label: "严重低分 <=2" },
  { value: "lowest_score", label: "最低分 case" },
  { value: "with_suggestion", label: "有改进建议" },
  { value: "notification_failed", label: "钉钉通知失败" },
  { value: "todo_failed", label: "钉钉待办失败" },
  { value: "cancelled", label: "已取消" }
];

function formatLocalDateTime(value: string | null | undefined): string {
  if (!value) return "未知时间";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return formatAdminDateTime(parsed);
}

function formatFileSize(bytes: number | null | undefined): string {
  if (!Number.isFinite(bytes) || !bytes || bytes <= 0) return "未知大小";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value >= 10 || unitIndex === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[unitIndex]}`;
}

function readConversationAuditHashState(): ConversationAuditHashState {
  if (typeof window === "undefined") return { query: "", conversationId: "", mode: "conversations" };
  const hash = window.location.hash;
  const queryStart = hash.indexOf("?");
  if (queryStart < 0) return { query: "", conversationId: "", mode: "conversations" };
  const params = new URLSearchParams(hash.slice(queryStart + 1));
  const conversationId = params.get("conversation")?.trim() ?? "";
  const rawMode = params.get("mode")?.trim();
  const mode: AuditMode =
    rawMode === "send_failures" || rawMode === "portal_presence" || rawMode === "api" || rawMode === "product_feedback" || rawMode === "ai_reviews" || rawMode === "customer_recovery"
      ? rawMode
      : "conversations";
  return {
    conversationId,
    query: params.get("query")?.trim() || conversationId,
    mode
  };
}

function displayUserLabel(user: AdminConversationUser | null): string {
  return user?.displayName || user?.email || "未关联用户";
}

function conversationAudienceLabel(audience: AdminConversationSummary["audience"]): string {
  if (audience === "brand_employee") return "品牌员工";
  if (audience === "external") return "外部客户";
  if (audience === "internal") return "内部";
  return "未关联";
}

function conversationSourceAudienceLabel(conversation: AdminConversationSummary): string {
  if (conversation.channel?.type === "action_connector") return "外部系统";
  if (conversation.audience === "brand_employee" && conversation.user?.publicBrandName) {
    return `${conversation.user.publicBrandName} · 品牌员工`;
  }
  return conversationAudienceLabel(conversation.audience);
}

function conversationChannelTargetLabel(conversation: AdminConversationSummary): string {
  const channel = conversation.channel;
  if (!channel) return displayUserLabel(conversation.user);
  if (channel.type === "zendesk") {
    return channel.externalConversationId ? `Zendesk #${channel.externalConversationId}` : "Zendesk 工单";
  }
  if (channel.type === "action_connector") {
    return conversationActionConnectorTargetLabel(channel);
  }
  if (channel.conversationType === "group") {
    return channel.externalGroupName || channel.externalGroupId || channel.externalConversationId || "钉钉群聊";
  }
  return channel.externalUserName || channel.externalUserId || channel.externalConversationId || "钉钉单聊";
}

function conversationActionConnectorTargetLabel(channel: AdminConversationChannelSummary): string {
  const source = conversationActionConnectorSourceLabel(channel);
  const user = channel.sourceUserDisplayName || channel.externalUserName || channel.externalUserId || "";
  if (source && user) return `${source} / ${user}`;
  return source || user || channel.externalConversationId || "Action Connector 会话";
}

function conversationActionConnectorSourceLabel(channel: AdminConversationChannelSummary): string {
  const instanceName = channel.sourceInstanceName?.trim();
  const instanceShortId = channel.sourceInstanceShortId?.trim();
  if (instanceName && channel.sourceInstanceNameIsDefault && instanceShortId) {
    return `${instanceName} · ${instanceShortId}`;
  }
  if (instanceName) return instanceName;
  if (channel.integrationName) return channel.integrationName;
  if (channel.sourceSystem) return formatSourceSystemLabel(channel.sourceSystem);
  return "";
}

function formatSourceSystemLabel(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  return /^[a-z0-9_-]{2,8}$/i.test(trimmed) ? trimmed.toUpperCase() : trimmed;
}

function conversationChannelBadgeLabel(channel: AdminConversationChannelSummary): string {
  if (channel.type === "zendesk") return "工单";
  if (channel.type === "action_connector") return "Connector";
  if (channel.conversationType === "group") return "群聊";
  if (channel.conversationType === "ticket") return "工单";
  return "单聊";
}

function conversationChannelUserFieldLabel(channel: AdminConversationChannelSummary): string {
  if (channel.type === "action_connector") return "外部用户";
  return channel.type === "zendesk" ? "Zendesk 请求者" : "钉钉用户";
}

function conversationChannelConversationFieldLabel(channel: AdminConversationChannelSummary): string {
  if (channel.type === "action_connector") return "会话 ID";
  return channel.type === "zendesk" ? "工单" : "会话";
}

function conversationChannelBotFieldLabel(channel: AdminConversationChannelSummary): string {
  if (channel.type === "action_connector") return "Connector";
  return channel.type === "zendesk" ? "集成实例" : "机器人";
}

function conversationChannelMessageFieldLabel(channel: AdminConversationChannelSummary): string {
  if (channel.type === "action_connector") return "最近请求 ID";
  return channel.type === "zendesk" ? "客户评论" : "外部消息";
}

function conversationStatusColor(status: string): string {
  return status === "archived" ? "default" : "processing";
}

function conversationAgentModeLabel(agentMode: AdminConversationAgentModeSummary | null | undefined): string {
  if (!agentMode) return "";
  return agentMode.name || agentMode.slug || agentMode.id;
}

function conversationAgentModeTitle(agentMode: AdminConversationAgentModeSummary | null | undefined): string {
  if (!agentMode) return "";
  const parts = [
    `智能体：${conversationAgentModeLabel(agentMode)}`,
    agentMode.slug ? `Slug：${agentMode.slug}` : "",
    `ID：${agentMode.id}`
  ].filter(Boolean);
  return parts.join("\n");
}

function compactFieldValue(value: string | null | undefined): string {
  const text = typeof value === "string" ? value.trim() : "";
  return text || "-";
}

function compactListValue(values: string[] | null | undefined): string {
  const items = Array.isArray(values) ? values.filter(Boolean) : [];
  return items.length > 0 ? items.join(", ") : "-";
}

function conversationSkillSummaryLabel(skillNames: string[]): string {
  const [firstSkill] = skillNames;
  if (!firstSkill) return "";
  return skillNames.length === 1 ? firstSkill : `${firstSkill} +${skillNames.length - 1}`;
}

function feedbackLabel(type: AdminConversationFeedback["type"]): string {
  return type === "positive" ? "赞" : "踩";
}

function feedbackColor(type: AdminConversationFeedback["type"]): string {
  return type === "positive" ? "success" : "error";
}

function productFeedbackTypeLabel(type: AdminProductFeedbackType): string {
  if (type === "feature_request") return "功能建议";
  if (type === "usability_issue") return "改进意见";
  if (type === "other") return "其他";
  return "Bug";
}

type ProductFeedbackImageAttachment = {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  dataUrl: string;
};

function recordFromUnknown(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value >= 10 || index === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[index]}`;
}

function productFeedbackImagesFromContext(context: unknown): ProductFeedbackImageAttachment[] {
  const root = recordFromUnknown(context);
  const attachments = recordFromUnknown(root?.attachments);
  const images = Array.isArray(attachments?.images) ? attachments.images : [];
  return images
    .map((item, index) => {
      const obj = recordFromUnknown(item);
      const dataUrl = typeof obj?.dataUrl === "string" ? obj.dataUrl : "";
      if (!dataUrl.startsWith("data:image/")) return null;
      return {
        id: typeof obj?.id === "string" && obj.id ? obj.id : `image-${index}`,
        name: typeof obj?.name === "string" && obj.name ? obj.name : `screenshot-${index + 1}`,
        mimeType: typeof obj?.mimeType === "string" ? obj.mimeType : "image",
        size: typeof obj?.size === "number" ? obj.size : 0,
        dataUrl
      };
    })
    .filter((item): item is ProductFeedbackImageAttachment => Boolean(item));
}

function productFeedbackStatusLabel(status: AdminProductFeedbackStatus): string {
  if (status === "triaged") return "已分诊";
  if (status === "in_progress") return "处理中";
  if (status === "resolved") return "已解决";
  if (status === "closed") return "已关闭";
  return "待处理";
}

function productFeedbackSeverityLabel(severity: AdminProductFeedbackRecord["severity"]): string {
  if (severity === "blocking") return "阻塞";
  if (severity === "high") return "高";
  if (severity === "low") return "低";
  if (severity === "medium") return "中";
  return "未标记";
}

function productFeedbackStatusColor(status: AdminProductFeedbackStatus): string {
  if (status === "resolved" || status === "closed") return "success";
  if (status === "in_progress") return "processing";
  if (status === "triaged") return "warning";
  return "error";
}

const RECOVERY_STATUS_OPTIONS: Array<{ value: AdminConversationRecoveryStatusFilter; label: string }> = [
  { value: "all", label: "全部状态" },
  { value: "open", label: "待跟进" },
  { value: "ready_to_notify", label: "待通知" },
  { value: "notified", label: "已通知" },
  { value: "closed", label: "已关闭" }
];

const RECOVERY_STATUS_UPDATE_OPTIONS: Array<{ value: AdminConversationRecoveryStatus; label: string }> =
  RECOVERY_STATUS_OPTIONS.filter((item): item is { value: AdminConversationRecoveryStatus; label: string } => item.value !== "all");
const RECOVERY_EMAIL_SUMMARY_PLACEHOLDER_BY_LANGUAGE: Record<RecoveryEmailTemplateLanguage, string> = {
  zh: "我们已完成相关服务体验的排查和处理。您可以重新进入 Bailey 继续使用；如果相同问题再次出现，可以直接回复这封邮件，我们会继续跟进。",
  en: "We have reviewed and addressed the related service experience issue. You can return to Bailey and continue using it. If the same issue appears again, reply to this email and we will follow up."
};
const RECOVERY_EMAIL_SUMMARY_PLACEHOLDERS = Object.values(RECOVERY_EMAIL_SUMMARY_PLACEHOLDER_BY_LANGUAGE);

function recoveryStatusLabel(status: AdminConversationRecoveryStatus): string {
  if (status === "ready_to_notify") return "待通知";
  if (status === "notified") return "已通知";
  if (status === "closed") return "已关闭";
  return "待跟进";
}

function recoveryStatusColor(status: AdminConversationRecoveryStatus): string {
  if (status === "notified" || status === "closed") return "success";
  if (status === "ready_to_notify") return "warning";
  return "error";
}

function recoveryAudienceLabel(audience: AdminConversationRecoveryCase["audience"]): string {
  if (audience === "external") return "外部客户";
  if (audience === "internal") return "内部用户";
  return "未识别";
}

function recoverySourceLabel(source: string): string {
  if (source === "portal_chat_stream") return "站内回答失败";
  if (source === "crest_chat_stream") return "CREST 回答失败";
  if (source === "dingtalk_bot_error") return "钉钉问答失败";
  if (source === "conversation_negative_feedback") return "回答差评";
  if (source === "product_feedback_blocking") return "阻塞反馈";
  if (source === "product_feedback_bug") return "高严重 Bug";
  return source || "未知来源";
}

function recoveryOccurrenceText(recoveryCase: Pick<AdminConversationRecoveryCase, "failureCount" | "reasonCode" | "source">): string {
  const count = recoveryCase.failureCount || 1;
  if (recoveryCase.reasonCode === "runtime_error" || recoveryCase.source.endsWith("_error") || recoveryCase.source.endsWith("_stream")) {
    return `失败 ${count} 次`;
  }
  return `记录 ${count} 次`;
}

function recoveryCompensationReasonLabel(reason: string): string {
  if (reason === "eligible") return "可赠送套餐天数";
  if (reason === "already_compensated") return "已赠送";
  if (reason === "missing_organization") return "缺少组织";
  if (reason === "missing_plan") return "缺少套餐";
  if (reason === "internal_or_non_customer") return "仅外部客户可赠送";
  return reason || "不可赠送";
}

function resolveRecoveryEmailTemplateLanguage(recoveryCase: AdminConversationRecoveryCase): RecoveryEmailTemplateLanguage {
  const enTemplate = recoveryCase.suggestedEmail.templates?.en;
  if (!enTemplate) return "zh";
  if (recoveryCase.suggestedEmail.subject === enTemplate.subject || recoveryCase.suggestedEmail.bodyText === enTemplate.bodyText) {
    return "en";
  }
  return recoveryCase.suggestedEmail.bodyText.includes("Resolution:") ? "en" : "zh";
}

function syncRecoverySummaryIntoEmailBody(
  body: string,
  previousSummary: string,
  nextSummary: string,
  language: RecoveryEmailTemplateLanguage
): string {
  const placeholder = RECOVERY_EMAIL_SUMMARY_PLACEHOLDERS.find((item) => body.includes(item));
  const nextText = nextSummary.trim() || placeholder || RECOVERY_EMAIL_SUMMARY_PLACEHOLDER_BY_LANGUAGE[language];
  if (placeholder) {
    return body.replace(placeholder, nextText);
  }
  const previousText = previousSummary.trim();
  return previousText && body.includes(previousText) ? body.replace(previousText, nextText) : body;
}

function redactInlineDataUrls(value: unknown): unknown {
  if (typeof value === "string") {
    return value.startsWith("data:image/") ? `[image data omitted, ${formatBytes(value.length)}]` : value;
  }
  if (Array.isArray(value)) {
    return value.map(redactInlineDataUrls);
  }
  const record = recordFromUnknown(value);
  if (!record) return value;
  return Object.fromEntries(Object.entries(record).map(([key, item]) => [key, redactInlineDataUrls(item)]));
}

function formatJsonBlock(value: unknown): string {
  if (value === undefined || value === null) return "无上下文";
  try {
    return JSON.stringify(redactInlineDataUrls(value), null, 2);
  } catch {
    return String(value);
  }
}

function roleLabel(role: AdminConversationTranscriptMessage["role"]): string {
  if (role === "user") return "用户";
  if (role === "assistant") return "助手";
  if (role === "tool") return "工具";
  return "系统";
}

function turnStatusLabel(
  status: AdminConversationTranscriptMessage["turnStatus"],
  role: AdminConversationTranscriptMessage["role"]
): string {
  if (status === "running") return "处理中";
  if (status === "cancelled") return "已中断";
  if (status === "disconnected") return role === "user" ? "未生成回复" : "未完整结束";
  if (status === "failed") return "执行失败";
  return "";
}

function turnStatusClassName(status: AdminConversationTranscriptMessage["turnStatus"]): string {
  if (status === "running") return "is-running";
  if (status === "cancelled") return "is-cancelled";
  if (status === "disconnected") return "is-disconnected";
  if (status === "failed") return "is-failed";
  return "";
}

function attachmentKindLabel(kind: AdminConversationTranscriptAttachment["kind"]): string {
  if (kind === "image") return "图片";
  if (kind === "document") return "文档";
  return "文件";
}

function timelineRowLabel(row: TranscriptTimelineRow): string {
  if (row.source === "question") return "助手提问";
  if (row.source === "answer") return "用户回答";
  if (row.source === "steer") return "用户引导";
  if (row.source === "local") return "本机操作";
  return processKindLabel(row.kind);
}

function processKindLabel(kind: AdminConversationTranscriptProcessRow["kind"]): string {
  if (kind === "reasoning") return "思考摘要";
  if (kind === "tool") return "工具";
  if (kind === "source") return "来源";
  if (kind === "meta") return "准备";
  if (kind === "done") return "完成";
  if (kind === "error") return "错误";
  if (kind === "debug") return "调试";
  return "步骤";
}

function decodeMaybeUri(value: string): string {
  if (!value.trim()) return "";
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function normalizeKnowledgeSetPath(value: string): string {
  return decodeMaybeUri(String(value || "").trim()).replace(/\\/g, "/");
}

function fileNameFromPath(filePath: string): string {
  const normalized = normalizeKnowledgeSetPath(filePath);
  if (!normalized) return "Untitled file";
  const parts = normalized.split("/").filter(Boolean);
  return parts[parts.length - 1] || normalized;
}

function flattenNodeText(value: ReactNode): string {
  if (value === null || value === undefined || typeof value === "boolean") return "";
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map((item) => flattenNodeText(item)).join("");
  if (typeof value === "object" && "props" in value) {
    return flattenNodeText((value as { props?: { children?: ReactNode } }).props?.children);
  }
  return "";
}

function isHttpUrl(value: string | undefined): value is string {
  return typeof value === "string" && /^https?:\/\//i.test(value.trim());
}

function isProtocolRelativeUrl(value: string | undefined): value is string {
  return typeof value === "string" && /^\/\//.test(value.trim());
}

function isAllowedInlineImageDataUrl(value: string): boolean {
  return /^data:image\/(?:png|jpe?g|gif|webp|bmp|avif);base64,[a-z0-9+/=\s]+$/i.test(value.trim());
}

function isAllowedBlobImageUrl(value: string): boolean {
  return /^blob:/i.test(value.trim());
}

const RAW_KNOWLEDGE_SET_IMAGE_DESTINATION_PATTERN =
  /(!\[[^\]\n]*\]\()(?!(?:<|https?:|data:|blob:|\/api\/(?:portal\/resources|admin\/conversations\/[^/]+|threads\/[^/]+)\/files\/content))(\/usr\/local\/agent-studio\/data\/knowledge-sets\/Docs\/.*?\.(?:png|jpe?g|gif|webp|bmp|svg|avif))(\))/giu;
const RAW_KNOWLEDGE_SET_MARKDOWN_DESTINATION_PATTERN =
  /(!?\[[^\]\n]*\]\()(?!(?:<|https?:|data:|blob:|\/api\/(?:portal\/resources|admin\/conversations\/[^/]+|threads\/[^/]+)\/files\/content))(\/usr\/local\/agent-studio\/data\/knowledge-sets\/Docs\/.*?\.(?:md|markdown|txt|json|pdf|html|htm|xml|ya?ml|png|jpe?g|gif|webp|bmp|svg|avif))(\))/giu;

const CONVERSATION_AUDIT_FILE_EXTENSIONS = new Set([
  "avif",
  "bmp",
  "csv",
  "conf",
  "config",
  "dbglog",
  "dio",
  "doc",
  "docx",
  "drawio",
  "gif",
  "htm",
  "html",
  "jpeg",
  "jpg",
  "json",
  "jsonl",
  "md",
  "markdown",
  "messages",
  "ndjson",
  "odg",
  "odp",
  "odt",
  "pdf",
  "png",
  "ppt",
  "pptx",
  "properties",
  "ps1",
  "rtf",
  "svg",
  "txt",
  "syslog",
  "log",
  "vsd",
  "vsdx",
  "webp",
  "xls",
  "xlsx",
  "ods",
  "xml",
  "yaml",
  "yml"
]);

type ConversationAuditMarkdownContext = {
  threadId?: string;
  workspace?: string | null;
};

type ConversationAuditFileTarget = {
  contentUrl: string;
  filePath: string;
};

function adminKnowledgeSetFileUrl(filePath: string): string {
  const query = new URLSearchParams({ path: normalizeKnowledgeSetPath(filePath) });
  return `/api/portal/resources/files/content?${query.toString()}`;
}

function adminThreadFileContentUrl(
  threadId: string,
  input: { relativePath?: string | null; filePath?: string | null }
): string | null {
  const normalizedThreadId = threadId.trim();
  if (!normalizedThreadId) return null;
  const query = new URLSearchParams();
  const relativePath = typeof input.relativePath === "string" ? input.relativePath.trim() : "";
  const filePath = typeof input.filePath === "string" ? input.filePath.trim() : "";
  if (relativePath) {
    query.set("relative_path", normalizeKnowledgeSetPath(relativePath));
  } else if (filePath) {
    query.set("path", normalizeKnowledgeSetPath(filePath));
  } else {
    return null;
  }
  return `/api/admin/conversations/${encodeURIComponent(normalizedThreadId)}/files/content?${query.toString()}`;
}

function preprocessConversationAuditMarkdown(text: string, options: { inlineVisualizations: boolean }): string {
  const fileCitations = projectCodexFileCitations(expandA2uiBlocks(text), "zh");
  // Visualizations need a thread to load from; elsewhere drop the directive line.
  const withDirectives = options.inlineVisualizations
    ? expandAssistantControlDirectives(fileCitations.markdown)
    : stripAssistantControlDirectives(fileCitations.markdown);
  return normalizeLatexDelimiters(
    withDirectives
      .replace(RAW_KNOWLEDGE_SET_IMAGE_DESTINATION_PATTERN, (_match, prefix, destination, suffix) => {
        return `${prefix}<${adminKnowledgeSetFileUrl(destination)}>${suffix}`;
      })
      .replace(RAW_KNOWLEDGE_SET_MARKDOWN_DESTINATION_PATTERN, (_match, prefix, destination, suffix) => {
        return `${prefix}<${destination}>${suffix}`;
      })
  );
}

function normalizeMarkdownDestination(value: string): string {
  const trimmed = value.trim();
  return trimmed.startsWith("<") && trimmed.endsWith(">") && trimmed.length > 1 ? trimmed.slice(1, -1).trim() : trimmed;
}

function fileExtensionFromTarget(value: string): string {
  const target = normalizeMarkdownDestination(value).split("#", 1)[0].split("?", 1)[0].trim().toLowerCase();
  const slashIndex = Math.max(target.lastIndexOf("/"), target.lastIndexOf("\\"));
  const fileName = target.slice(slashIndex + 1);
  const dotIndex = fileName.lastIndexOf(".");
  if (dotIndex < 0 || dotIndex === fileName.length - 1) return "";
  return fileName.slice(dotIndex + 1);
}

function hasKnownFileExtension(value: string): boolean {
  return CONVERSATION_AUDIT_FILE_EXTENSIONS.has(fileExtensionFromTarget(value));
}

const CONVERSATION_AUDIT_PAGINATED_OFFICE_EXTENSIONS = new Set([
  "doc",
  "docx",
  "odg",
  "odp",
  "odt",
  "ppt",
  "pptx",
  "rtf",
  "vsd",
  "vsdx"
]);

function adminPaginatedPreviewUrl(contentUrl: string, filePath: string, pageNumber?: number): string {
  const extension = fileExtensionFromTarget(filePath);
  if (extension === "drawio" || extension === "dio") {
    const parsed = new URL(contentUrl, "https://agent-studio.invalid");
    parsed.searchParams.set("preview", "diagram");
    return `${parsed.pathname}${parsed.search}`;
  }
  if (!CONVERSATION_AUDIT_PAGINATED_OFFICE_EXTENSIONS.has(extension)) {
    return contentUrl;
  }
  const parsed = new URL(contentUrl, "https://agent-studio.invalid");
  parsed.searchParams.set("preview", "pdf");
  if (pageNumber && pageNumber > 0) parsed.hash = `page=${pageNumber}`;
  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

function isLikelyBareExternalUrl(value: string): boolean {
  const normalized = normalizeMarkdownDestination(value);
  if (!normalized || normalized.startsWith("#")) return false;
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(normalized)) return false;
  if (/[\\\s]/.test(normalized)) return false;
  if (normalized.startsWith("/") || normalized.startsWith(".")) return false;
  return /^(?:www\.|[a-z0-9-]+(?:\.[a-z0-9-]+)+)(?::\d+)?(?:[/?#].*)?$/i.test(normalized);
}

function normalizeConversationAuditLinkHref(href: string): string {
  const normalized = normalizeMarkdownDestination(href);
  if (!normalized) return "";
  if (/^(?:javascript|data|blob):/i.test(normalized)) return "";
  if (isProtocolRelativeUrl(normalized)) return `https:${normalized}`;
  if (/^(?:https?|mailto|tel):/i.test(normalized)) return normalized;
  if (isLikelyBareExternalUrl(normalized) && !hasKnownFileExtension(normalized)) return `https://${normalized}`;
  return normalized;
}

function isPathInsideBrowser(parentPath: string, candidatePath: string): boolean {
  const parent = normalizeKnowledgeSetPath(parentPath).replace(/\/+$/g, "");
  const candidate = normalizeKnowledgeSetPath(candidatePath);
  if (!parent || !candidate) return false;
  return candidate === parent || candidate.startsWith(`${parent}/`);
}

function isLikelyRelativeFileTarget(value: string): boolean {
  const normalized = normalizeMarkdownDestination(value);
  if (!normalized || normalized.startsWith("#")) return false;
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(normalized)) return false;
  if (isLikelyBareExternalUrl(normalized) && !hasKnownFileExtension(normalized)) return false;
  if (normalized.startsWith("/")) return hasKnownFileExtension(normalized);
  return hasKnownFileExtension(normalized) || normalized.includes("/") || normalized.includes("\\");
}

function fileTargetFromContentEndpoint(
  href: string,
  context: ConversationAuditMarkdownContext
): ConversationAuditFileTarget | null {
  try {
    const parsed = new URL(normalizeMarkdownDestination(href), window.location.href);
    if (parsed.origin !== window.location.origin) return null;

    if (parsed.pathname === "/api/portal/resources/files/content") {
      const filePath = normalizeKnowledgeSetPath(parsed.searchParams.get("path") || "");
      return filePath ? { filePath, contentUrl: adminKnowledgeSetFileUrl(filePath) } : null;
    }

    const adminThreadMatch = parsed.pathname.match(/^\/api\/admin\/conversations\/([^/]+)\/files\/content$/);
    if (adminThreadMatch) {
      const relativePath = normalizeKnowledgeSetPath(parsed.searchParams.get("relative_path") || "");
      const filePath = normalizeKnowledgeSetPath(parsed.searchParams.get("path") || relativePath);
      return filePath ? { filePath, contentUrl: `${parsed.pathname}${parsed.search}${parsed.hash}` } : null;
    }

    const portalThreadMatch = parsed.pathname.match(/^\/api\/threads\/([^/]+)\/files\/content$/);
    if (portalThreadMatch) {
      const threadId = context.threadId?.trim() || decodeURIComponent(portalThreadMatch[1] || "");
      const relativePath = normalizeKnowledgeSetPath(parsed.searchParams.get("relative_path") || "");
      const filePath = normalizeKnowledgeSetPath(parsed.searchParams.get("path") || "");
      const contentUrl = adminThreadFileContentUrl(threadId, { relativePath, filePath });
      const displayPath = filePath || relativePath;
      return contentUrl && displayPath ? { filePath: displayPath, contentUrl: `${contentUrl}${parsed.hash}` } : null;
    }
  } catch {
    return null;
  }

  return null;
}

function resolveConversationAuditFileTarget(
  href: string,
  context: ConversationAuditMarkdownContext
): ConversationAuditFileTarget | null {
  const normalized = normalizeMarkdownDestination(href);
  if (!normalized || normalized.startsWith("#")) return null;

  const contentEndpointTarget = fileTargetFromContentEndpoint(normalized, context);
  if (contentEndpointTarget) return contentEndpointTarget;

  const knowledgeSetFilePath = resolveKnowledgeSetFilePathFromHref(normalized);
  if (knowledgeSetFilePath) {
    return {
      filePath: knowledgeSetFilePath,
      contentUrl: adminKnowledgeSetFileUrl(knowledgeSetFilePath)
    };
  }

  const threadId = context.threadId?.trim() || "";
  if (!threadId) return null;

  const workspace = typeof context.workspace === "string" ? context.workspace.trim() : "";
  if (workspace && isPathInsideBrowser(workspace, normalized)) {
    const contentUrl = adminThreadFileContentUrl(threadId, { filePath: normalized });
    return contentUrl ? { filePath: normalized, contentUrl } : null;
  }

  if (isLikelyRelativeFileTarget(normalized)) {
    const contentUrl = adminThreadFileContentUrl(threadId, { filePath: normalized });
    return contentUrl ? { filePath: normalized, contentUrl } : null;
  }

  return null;
}

function resolveConversationAuditImageSrc(
  src: string,
  context: ConversationAuditMarkdownContext
): string {
  const normalized = normalizeMarkdownDestination(src);
  if (!normalized) return "";
  const fileTarget = resolveConversationAuditFileTarget(normalized, context);
  if (fileTarget) return fileTarget.contentUrl;
  if (isAllowedInlineImageDataUrl(normalized) || isAllowedBlobImageUrl(normalized)) return normalized;
  if (isProtocolRelativeUrl(normalized)) return `https:${normalized}`;
  if (isHttpUrl(normalized)) return normalized;
  return "";
}

const INLINE_REFERENCE_HREF = /^(skill|attachment):[A-Za-z0-9%_.~-]+$/;

export const conversationAuditMarkdownUrlTransform: UrlTransform = (url, key) => {
  const normalized = normalizeMarkdownDestination(url);
  if (key === "src" && (isAllowedInlineImageDataUrl(normalized) || isAllowedBlobImageUrl(normalized))) {
    return normalized;
  }
  // Portal inline references (skill chips / attachment chips) — rendered as chips, never navigated.
  if (key === "href" && INLINE_REFERENCE_HREF.test(normalized)) return normalized;
  return defaultUrlTransform(url);
};

function resolveKnowledgeSetFilePathFromHref(href: string): string | null {
  const rawHref = href.trim();
  if (!rawHref) return null;
  const normalized =
    rawHref.startsWith("<") && rawHref.endsWith(">") && rawHref.length > 1 ? rawHref.slice(1, -1).trim() : rawHref;
  const decoded = normalizeKnowledgeSetPath(normalized);
  if (decoded.startsWith("/usr/local/agent-studio/data/knowledge-sets/")) return decoded;

  try {
    const parsed = new URL(normalized, window.location.href);
    if (parsed.origin !== window.location.origin) return null;
    if (parsed.pathname !== "/api/portal/resources/files/content") return null;
    return normalizeKnowledgeSetPath(parsed.searchParams.get("path") || "");
  } catch {
    return null;
  }
}

function ConversationAuditMarkdownLink(props: {
  href?: string;
  className?: string;
  children?: ReactNode;
  threadId?: string;
  workspace?: string | null;
  [key: string]: unknown;
}) {
  const { href, className, children, threadId, workspace, ...rest } = props;
  const inlineReference = typeof href === "string" ? INLINE_REFERENCE_HREF.exec(href.trim()) : null;
  if (inlineReference) {
    const isSkill = inlineReference[1] === "skill";
    const Icon = isSkill ? Package : Paperclip;
    return (
      <span
        className={`admin-inline-reference-chip is-${inlineReference[1]}`}
        title={isSkill ? "用户在输入框中指定的技能" : "用户在正文中引用的附件（文件见消息下方）"}
      >
        <Icon size={12} aria-hidden="true" />
        <span className="admin-inline-reference-kind">{isSkill ? "技能" : "附件"}</span>
        <span className="admin-inline-reference-name">{children}</span>
      </span>
    );
  }
  const inlineVisualizationFile = threadId ? resolveInlineVisualizationFile(href) : "";
  if (threadId && inlineVisualizationFile) {
    const query = new URLSearchParams({ file: inlineVisualizationFile });
    return (
      <InlineVisualization
        contentPath={`/api/admin/conversations/${encodeURIComponent(threadId)}/visualizations/content?${query.toString()}`}
        storageKey={`admin:${threadId}:${inlineVisualizationFile}`}
        label={children}
        notice="只读预览"
      />
    );
  }
  const fileCitation = typeof href === "string" ? parseCodexFileCitationHref(href) : null;
  if (fileCitation) {
    const contentUrl = adminThreadFileContentUrl(threadId || "", { filePath: fileCitation.previewPath });
    if (!contentUrl) return <span className={className}>{children}</span>;
    const previewUrl = adminPaginatedPreviewUrl(contentUrl, fileCitation.previewPath, fileCitation.pageNumber);
    return (
      <a
        className={["admin-conversation-file-citation", className].filter(Boolean).join(" ")}
        href={previewUrl}
        target="_blank"
        rel="noreferrer"
        aria-label={`引用 ${fileCitation.id}：${fileCitation.displayName}`}
        {...rest}
      >
        {children}
      </a>
    );
  }
  const fileTarget = typeof href === "string" ? resolveConversationAuditFileTarget(href, { threadId, workspace }) : null;
  if (fileTarget) {
    const displayName = flattenNodeText(children).trim() || fileNameFromPath(fileTarget.filePath);
    const previewUrl = adminPaginatedPreviewUrl(fileTarget.contentUrl, fileTarget.filePath);
    return (
      <span className="admin-conversation-file-card" role="group" aria-label={`File ${displayName}`}>
        <span className="admin-conversation-file-meta">
          <span className="admin-conversation-file-tag">File</span>
          <span className="admin-conversation-file-name">{displayName}</span>
          <span className="admin-conversation-file-path">{fileTarget.filePath}</span>
        </span>
        <a
          className="admin-conversation-file-btn"
          href={previewUrl}
          target="_blank"
          rel="noreferrer"
        >
          Open
        </a>
      </span>
    );
  }

  const resolvedHref = typeof href === "string" ? normalizeConversationAuditLinkHref(href) : "";
  if (!resolvedHref) return <span className={className}>{children}</span>;
  return (
    <a className={className} href={resolvedHref} target="_blank" rel="noreferrer" {...rest}>
      {children}
    </a>
  );
}

function ConversationAuditMarkdownImage(props: {
  src?: string;
  alt?: string;
  className?: string;
  title?: string;
  threadId?: string;
  workspace?: string | null;
  [key: string]: unknown;
}) {
  const { src, alt, className, title, threadId, workspace, ...rest } = props;
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const normalizedSrc = typeof src === "string" ? normalizeMarkdownDestination(src) : "";
  const resolvedSrc = normalizedSrc ? resolveConversationAuditImageSrc(normalizedSrc, { threadId, workspace }) : "";
  const caption = typeof alt === "string" ? alt.trim() : "";
  const imageTitle = typeof title === "string" ? title.trim() : "";
  const ariaLabel = caption || imageTitle || "Open image detail";

  useEffect(() => {
    if (!lightboxOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setLightboxOpen(false);
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [lightboxOpen]);

  if (!resolvedSrc) {
    return (
      <span className="admin-conversation-image-missing" title={normalizedSrc || undefined}>
        {caption || "Image unavailable"}
      </span>
    );
  }

  return (
    <span className="admin-conversation-image-card">
      <button
        type="button"
        className="admin-conversation-image-trigger"
        aria-label={ariaLabel}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setLightboxOpen(true);
        }}
      >
        <img
          {...rest}
          className={className ? `admin-conversation-image ${className}` : "admin-conversation-image"}
          src={resolvedSrc}
          alt={caption}
          title={imageTitle || undefined}
          loading="lazy"
        />
      </button>
      {caption ? <span className="admin-conversation-image-caption">{caption}</span> : null}
      {lightboxOpen && typeof document !== "undefined"
        ? createPortal(
            <div
              className="admin-conversation-image-lightbox"
              role="dialog"
              aria-modal="true"
              aria-label={ariaLabel}
              onClick={() => setLightboxOpen(false)}
            >
              <button
                type="button"
                className="admin-conversation-image-lightbox-close"
                aria-label="关闭图片详情"
                onClick={() => setLightboxOpen(false)}
              >
                ×
              </button>
              <figure className="admin-conversation-image-lightbox-figure" onClick={(event) => event.stopPropagation()}>
                <img className="admin-conversation-image-lightbox-image" src={resolvedSrc} alt={caption} />
                {caption || imageTitle ? (
                  <figcaption className="admin-conversation-image-lightbox-caption">{caption || imageTitle}</figcaption>
                ) : null}
              </figure>
            </div>,
            document.body
          )
        : null}
    </span>
  );
}

export function ConversationAuditMarkdown(props: {
  text: string;
  className?: string;
  threadId?: string;
  workspace?: string | null;
}) {
  const inlineVisualizations = Boolean(props.threadId);
  const processedText = useMemo(
    () => preprocessConversationAuditMarkdown(props.text, { inlineVisualizations }),
    [props.text, inlineVisualizations]
  );
  // Card media (Figure, Image, Video, Audio) loads the same files a Markdown image here would.
  const resolveCardMedia = useCallback<A2uiImageResolver>(
    (src) => resolveConversationAuditFileTarget(src, { threadId: props.threadId, workspace: props.workspace })?.contentUrl ?? null,
    [props.threadId, props.workspace]
  );
  const CardLink = useMemo(
    () =>
      function CardLink(link: A2uiLinkProps) {
        return <ConversationAuditMarkdownLink href={link.href} threadId={props.threadId} workspace={props.workspace}>{link.children}</ConversationAuditMarkdownLink>;
      },
    [props.threadId, props.workspace]
  );
  return (
    <div className={props.className ? `conversation-audit-markdown ${props.className}` : "conversation-audit-markdown"}>
      <ReactMarkdown
        rehypePlugins={MARKDOWN_REHYPE_PLUGINS}
        remarkPlugins={MARKDOWN_REMARK_PLUGINS}
        urlTransform={conversationAuditMarkdownUrlTransform}
        components={{
          pre: ({ children, ...rest }) => {
            const a2ui = extractA2uiCodeFromPreChildren(children);
            if (a2ui) return <A2uiBlock code={a2ui.code} complete={a2ui.complete} mode="readonly" showErrorDetail resolveImage={resolveCardMedia} renderLink={CardLink} />;
            const mermaidCode = extractMermaidCodeFromPreChildren(children);
            if (mermaidCode) return <MarkdownMermaidBlock code={mermaidCode} />;
            return <pre {...rest}>{children}</pre>;
          },
          table: MarkdownTable as never,
          a: ({ href, className, children, ...rest }) => (
            <ConversationAuditMarkdownLink
              href={href}
              className={className}
              threadId={props.threadId}
              workspace={props.workspace}
              {...rest}
            >
              {children}
            </ConversationAuditMarkdownLink>
          ),
          img: ({ src, alt, className, title, ...rest }) => (
            <ConversationAuditMarkdownImage
              src={src}
              alt={alt}
              className={className}
              title={title}
              threadId={props.threadId}
              workspace={props.workspace}
              {...rest}
            />
          )
        }}
      >
        {processedText}
      </ReactMarkdown>
    </div>
  );
}

function TranscriptAttachmentList(props: {
  attachments: AdminConversationTranscriptAttachment[];
  threadId: string;
  workspace: string | null;
}) {
  if (props.attachments.length === 0) return null;
  return (
    <div className="admin-conversation-attachment-list">
      {props.attachments.map((attachment) => {
        const contentUrl =
          attachment.contentUrl ??
          adminThreadFileContentUrl(props.threadId, {
            relativePath: attachment.relativePath,
            filePath: attachment.path
          });
        const previewUrl = contentUrl
          ? adminPaginatedPreviewUrl(
              contentUrl,
              attachment.relativePath || attachment.path || attachment.name
            )
          : null;
        if (attachment.kind === "image" && contentUrl) {
          return (
            <div key={attachment.id} className="admin-conversation-image-attachment">
              <ConversationAuditMarkdownImage
                src={contentUrl}
                alt={attachment.name}
                title={[attachment.mimeType, formatFileSize(attachment.bytes)].filter(Boolean).join(" • ")}
                threadId={props.threadId}
                workspace={props.workspace}
              />
            </div>
          );
        }
        return (
          <div key={attachment.id} className="admin-conversation-file-card">
            <span className="admin-conversation-file-meta">
              <span className="admin-conversation-file-tag">{attachmentKindLabel(attachment.kind)}</span>
              <span className="admin-conversation-file-name">{attachment.name}</span>
              <span className="admin-conversation-file-extra">
                {[attachment.mimeType, formatFileSize(attachment.bytes)].filter(Boolean).join(" • ")}
              </span>
              <span className="admin-conversation-file-path">{attachment.relativePath || attachment.path || "未记录路径"}</span>
            </span>
            {previewUrl ? (
              <a className="admin-conversation-file-btn" href={previewUrl} target="_blank" rel="noreferrer">
                打开
              </a>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function TranscriptProcessModal(props: {
  open: boolean;
  onClose(): void;
  role: AdminConversationTranscriptMessage["role"];
  createdAt: string | null;
  processRows: TranscriptTimelineRow[];
  threadId: string;
  workspace: string | null;
}) {
  const processRows = props.processRows;
  return (
    <Modal
      open={props.open}
      onCancel={props.onClose}
      footer={null}
      width={920}
      title="助手处理过程"
      destroyOnHidden
    >
      <div className="admin-conversation-trace-modal">
        <div className="admin-conversation-trace-header">
          <span>{roleLabel(props.role)}</span>
          <span>{formatLocalDateTime(props.createdAt)}</span>
          <span>{processRows.length} 条过程记录</span>
        </div>
        <div className="trace-panel admin-conversation-trace-panel">
          <ol className="trace-timeline admin-conversation-trace-timeline">
            {processRows.map((row, index) => {
              const shouldOpen = row.kind === "error" || index === processRows.length - 1;
              return (
                <li key={row.id || `trace-row-${index + 1}`} className="trace-line">
                  <span className={`trace-node trace-node-${row.kind} ${shouldOpen ? "trace-node-active" : ""}`} />
                  <details className={`trace-card trace-step ${shouldOpen ? "trace-step-active" : ""}`} open={shouldOpen}>
                    <summary className="trace-card-head trace-step-summary">
                      <span className={`trace-pill trace-pill-${row.kind} ${row.source !== "process" ? "is-interaction" : ""}`}>
                        {timelineRowLabel(row)}
                      </span>
                      <span className="trace-item-title">
                        {row.localOperation
                          ? `${localOperationVerb(row.localOperation.op)} · ${localOperationStatusLabel(row.localOperation)} · ${row.title}`
                          : row.title}
                      </span>
                      {row.at ? <span className="trace-item-time">{formatLocalDateTime(row.at)}</span> : null}
                    </summary>
                    {row.localOperation ? (
                      <div className="admin-conversation-trace-detail">
                        <TranscriptLocalOperations threadId={props.threadId} operations={[row.localOperation]} />
                      </div>
                    ) : row.detail ? (
                      <div className="admin-conversation-trace-detail">
                        <ConversationAuditMarkdown text={row.detail} threadId={props.threadId} workspace={props.workspace} />
                      </div>
                    ) : null}
                  </details>
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </Modal>
  );
}

type TranscriptInstructionRead = NonNullable<AdminConversationTranscriptMessage["instructionReads"]>[number];

function ConversationAuditArtifactFiles(props: {
  changes: CodexFileChangeView[];
  threadId: string;
}) {
  return (
    <ArtifactFileList
      changes={props.changes}
      resolveActions={(change) => {
        const contentUrl = adminThreadFileContentUrl(props.threadId, { filePath: change.path }) || "";
        return {
          previewUrl: change.canPreview && contentUrl
            ? adminPaginatedPreviewUrl(contentUrl, change.path)
            : "",
          downloadUrl: change.canDownload && contentUrl
            ? `${contentUrl}${contentUrl.includes("?") ? "&" : "?"}disposition=attachment`
            : ""
        };
      }}
    />
  );
}

function TranscriptInstructionReadChips(props: { reads: TranscriptInstructionRead[] }) {
  return (
    <div className="admin-instruction-read-list" aria-label="已读取的指令">
      {props.reads.map((read) => {
        const isCapability = read.kind === "capability";
        const Icon = isCapability ? Sparkles : Package;
        return (
          <span key={read.id} className={`admin-instruction-read-chip is-${read.kind}`}>
            <span className="admin-instruction-read-icon" aria-hidden="true"><Icon size={14} /></span>
            <span className="admin-instruction-read-kind">{isCapability ? "能力" : "技能"}</span>
            <span className="admin-instruction-read-separator" aria-hidden="true">·</span>
            <span className="admin-instruction-read-name">{read.name}</span>
          </span>
        );
      })}
    </div>
  );
}

function TranscriptInstructionReadModal(props: {
  open: boolean;
  onClose(): void;
  reads: TranscriptInstructionRead[];
}) {
  return (
    <Modal
      open={props.open}
      onCancel={props.onClose}
      footer={null}
      width={760}
      title="指令读取详情"
      destroyOnHidden
    >
      <div className="admin-instruction-read-modal-copy">
        仅记录助手实际读取过的 Skill 指令；可发现或已安装但未读取的项目不会出现在这里。
      </div>
      <div className="admin-instruction-read-table-wrap">
        <table className="admin-instruction-read-table">
          <thead>
            <tr><th>类型</th><th>名称</th><th>触发方式</th><th>读取时间</th></tr>
          </thead>
          <tbody>
            {props.reads.map((read) => (
              <tr key={read.id}>
                <td><span className={`admin-instruction-read-type is-${read.kind}`}>{read.kind === "capability" ? "能力" : "技能"}</span></td>
                <td><code>{read.name}</code></td>
                <td>{read.trigger === "selected" ? "用户选择" : "系统自动"}</td>
                <td>{formatLocalDateTime(read.readAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

function userInputRequestStatusLabel(request: AdminConversationTranscriptUserInputRequest): string {
  if (request.status === "answered") {
    return request.answer?.via === "steer" ? "已回答（运行中引导）" : "已回答（后续消息）";
  }
  return request.status === "skipped" ? "未回答（用户继续了对话）" : "等待回答";
}

function TranscriptUserInputRequestCard(props: { request: AdminConversationTranscriptUserInputRequest }) {
  const { request } = props;
  return (
    <section className={`admin-user-input-card is-${request.status}`} aria-label="助手提问">
      <header className="admin-user-input-head">
        <MessageCircleQuestion size={15} aria-hidden="true" />
        <span className="admin-user-input-title">助手提问（边问边干）</span>
        <span className={`admin-user-input-status is-${request.status}`}>{userInputRequestStatusLabel(request)}</span>
        {request.askedAt ? <span className="admin-user-input-time">{formatLocalDateTime(request.askedAt)}</span> : null}
      </header>
      <ol className="admin-user-input-questions">
        {request.questions.map((question, index) => (
          <li key={`${request.id}-${index}`}>
            <p className="admin-user-input-question">
              {request.questions.length > 1 ? <span className="admin-user-input-index">{index + 1}/{request.questions.length}</span> : null}
              {question.title}
            </p>
            {question.options.length > 0 ? (
              <ul className="admin-user-input-options">
                {question.options.map((option, optionIndex) => (
                  <li key={`${request.id}-${index}-${optionIndex}`}>
                    <span className="admin-user-input-option-text">{option}</span>
                    {optionIndex === 0 ? <span className="admin-user-input-recommended">推荐</span> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <span className="admin-user-input-freeform">自由作答</span>
            )}
          </li>
        ))}
      </ol>
      {request.answer ? (
        <div className="admin-user-input-answer">
          <span className="admin-user-input-answer-label">
            用户回答{request.answer.at ? ` · ${formatLocalDateTime(request.answer.at)}` : ""}
          </span>
          <p className="admin-user-input-answer-text">{request.answer.text}</p>
        </div>
      ) : null}
    </section>
  );
}

function steerStatusLabel(event: AdminConversationTranscriptSteerEvent): string {
  if (event.status === "accepted") return "已送达";
  if (event.status === "failed") return event.errorCode ? `未送达 · ${event.errorCode}` : "未送达";
  return "发送中";
}

function TranscriptSteerEventList(props: { events: AdminConversationTranscriptSteerEvent[] }) {
  return (
    <div className="admin-steer-event-list" aria-label="运行中引导">
      {props.events.map((event) => (
        <div key={event.id} className={`admin-steer-event is-${event.status}`}>
          <div className="admin-steer-event-meta">
            <span className="admin-steer-event-label">用户运行中引导</span>
            <span className={`admin-steer-event-status is-${event.status}`}>{steerStatusLabel(event)}</span>
            <span className="admin-steer-event-time">{formatLocalDateTime(event.createdAt)}</span>
          </div>
          <p className="admin-steer-event-message">{event.message}</p>
        </div>
      ))}
    </div>
  );
}

function TranscriptTurnOutcomePanel(props: { outcome: AdminConversationTranscriptTurnOutcome }) {
  const { outcome } = props;
  const codes = [outcome.code, outcome.reasonCode && outcome.reasonCode !== outcome.code?.toLowerCase() ? outcome.reasonCode : null]
    .filter(Boolean)
    .join(" · ");
  return (
    <section className={`admin-turn-outcome is-${outcome.kind}`} aria-label="本轮未完成原因">
      <div className="admin-turn-outcome-head">
        <span className="admin-turn-outcome-label">{outcome.label}</span>
        {codes ? <code className="admin-turn-outcome-code">{codes}</code> : null}
        {outcome.autoRecoveryAttempted ? <span className="admin-turn-outcome-tag">已自动重试一次</span> : null}
      </div>
      <p className="admin-turn-outcome-reason">{outcome.reason}</p>
      {outcome.rawDetail ? (
        <details className="admin-turn-outcome-raw">
          <summary>原始信息</summary>
          <pre>{outcome.rawDetail}</pre>
        </details>
      ) : null}
    </section>
  );
}

function TranscriptFeedbackBadges(props: { feedback: AdminConversationFeedback[] }) {
  if (props.feedback.length === 0) return null;
  return (
    <div className="admin-message-feedback-list" aria-label="用户对这条回答的反馈">
      {props.feedback.map((item) => (
        <div key={item.id} className={`admin-message-feedback is-${item.type}`}>
          {item.type === "positive" ? <ThumbsUp size={13} aria-hidden="true" /> : <ThumbsDown size={13} aria-hidden="true" />}
          <span className="admin-message-feedback-label">{item.type === "positive" ? "用户点赞" : "用户点踩"}</span>
          {item.comment ? <span className="admin-message-feedback-comment">{item.comment}</span> : null}
          <span className="admin-message-feedback-time">{formatLocalDateTime(item.updatedAt || item.createdAt)}</span>
        </div>
      ))}
    </div>
  );
}

function TranscriptAlternateBranches(props: {
  messages: AdminConversationTranscriptMessage[];
  forceOpen: boolean;
  renderMessage(message: AdminConversationTranscriptMessage): ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const expanded = open || props.forceOpen;
  const userCount = props.messages.filter((message) => message.role === "user").length;
  const assistantCount = props.messages.filter((message) => message.role === "assistant").length;
  const counts = [userCount ? `${userCount} 条用户消息` : "", assistantCount ? `${assistantCount} 条助手回复` : ""]
    .filter(Boolean)
    .join("、");
  return (
    <section className={`admin-branch-group ${expanded ? "is-open" : ""}`} aria-label="其他分支版本">
      <button type="button" className="admin-branch-group-toggle" aria-expanded={expanded} onClick={() => setOpen(!expanded)}>
        <GitBranch size={14} aria-hidden="true" />
        <span>其他版本：{counts || `${props.messages.length} 条消息`}</span>
        <span className="admin-branch-group-hint">用户编辑、重新生成或运行中被拒的消息，portal 当前不显示</span>
        <span className="admin-branch-group-action">{expanded ? "收起" : "展开"}</span>
      </button>
      {expanded ? <div className="admin-branch-group-body">{props.messages.map(props.renderMessage)}</div> : null}
    </section>
  );
}

function TranscriptMessageBubble(props: {
  message: AdminConversationTranscriptMessage;
  highlighted: boolean;
  threadId: string;
  workspace: string | null;
  feedback?: AdminConversationFeedback[];
  onMount(node: HTMLElement | null): void;
}) {
  const [processModalOpen, setProcessModalOpen] = useState(false);
  const [instructionReadModalOpen, setInstructionReadModalOpen] = useState(false);
  const isUser = props.message.role === "user";
  const isAssistant = props.message.role === "assistant";
  const attachmentCount = props.message.attachments.length;
  const processRows = Array.isArray(props.message.processRows) ? props.message.processRows : [];
  const timelineRows = useMemo(
    () => (isAssistant ? buildTranscriptProcessTimeline(props.message) : []),
    [isAssistant, props.message]
  );
  const turnOutcome = isAssistant ? props.message.turnOutcome : undefined;
  const branch = props.message.branch;
  const feedback = props.feedback ?? [];
  const instructionReads = Array.isArray(props.message.instructionReads) ? props.message.instructionReads : [];
  const fileChanges = collectCodexFileChanges(props.message.fileChangeData)
    .filter((change) => change.canPreview || change.canDownload);
  const statusLabel = props.message.turnStatus === "completed"
    ? ""
    : turnOutcome?.label || turnStatusLabel(props.message.turnStatus, props.message.role);
  const userInputRequests = isAssistant && Array.isArray(props.message.userInputRequests) ? props.message.userInputRequests : [];
  // Steers that answered a question card are shown inside that card, like in the portal.
  const answeredRequestIds = new Set(
    userInputRequests.filter((request) => request.answer?.via === "steer").map((request) => request.id)
  );
  const steerEvents = (isAssistant && Array.isArray(props.message.steerEvents) ? props.message.steerEvents : [])
    .filter((event) => !(event.status === "accepted" && event.userInputRequestId && answeredRequestIds.has(event.userInputRequestId)));
  const questionTexts = new Set(userInputRequests.map((request) => request.text?.trim()).filter(Boolean));
  const bodyText = questionTexts.has(props.message.text.trim()) ? "" : props.message.text;
  const hasInteractions = userInputRequests.length > 0 || steerEvents.length > 0;
  
  // Exclude system/tool for cleaner view unless needed
  if (!isUser && !isAssistant && !props.message.text && attachmentCount === 0 && processRows.length === 0 && instructionReads.length === 0) return null;

  return (
    <>
      <div
        className={`admin-chat-bubble-container ${isUser ? 'is-user' : 'is-assistant'}`}
        ref={props.onMount}
      >
        <div className="admin-chat-meta">
          <span>{roleLabel(props.message.role)} • {formatLocalDateTime(props.message.createdAt)}</span>
          {branch && branch.siblingCount > 1 ? (
            <span
              className={`admin-chat-branch-tag ${branch.active ? "" : "is-alternate"}`}
              title={branch.active ? "用户在 portal 中看到的是这个版本，可通过版本切换查看其他版本" : "portal 当前未显示这个版本"}
            >
              版本 {branch.siblingIndex}/{branch.siblingCount}
            </span>
          ) : null}
          {isUser && props.message.executionLocation ? (
            <TranscriptExecutionLocationChip location={props.message.executionLocation} />
          ) : null}
          {statusLabel ? (
            <span
              className={`admin-chat-turn-status ${turnStatusClassName(props.message.turnStatus)}`}
              title={props.message.turnStatusReason ?? statusLabel}
            >
              {statusLabel}
            </span>
          ) : null}
        </div>
        <div className="admin-chat-bubble" style={{ outline: props.highlighted ? '2px solid var(--admin-color-accent)' : 'none' }}>
          {isAssistant && (instructionReads.length > 0 || timelineRows.length > 0 || props.message.memoryUsed) ? (
            <div className="admin-chat-bubble-context">
              {props.message.memoryUsed ? (
                <span className="admin-memory-chip" title="portal 显示“已参考你的记忆”：本次回答查阅了用户记忆">
                  <Brain size={13} aria-hidden="true" />
                  已参考用户记忆
                </span>
              ) : null}
              {instructionReads.length > 0 ? (
                <div className="admin-instruction-read-summary">
                  <span className="admin-instruction-read-summary-label">指令已读取</span>
                  <TranscriptInstructionReadChips reads={instructionReads} />
                  <Button
                    type="link"
                    size="small"
                    className="admin-instruction-read-detail-btn"
                    onClick={() => setInstructionReadModalOpen(true)}
                  >
                    查看详情
                  </Button>
                </div>
              ) : null}
              {timelineRows.length > 0 ? (
                <Button
                  type="text"
                  size="small"
                  className="admin-conversation-trace-btn"
                  onClick={() => setProcessModalOpen(true)}
                >
                  查看过程 · {timelineRows.length}
                </Button>
              ) : null}
            </div>
          ) : null}
          {isAssistant && props.message.localOperations && props.message.localOperations.length > 0 ? (
            <TranscriptLocalOperations threadId={props.threadId} operations={props.message.localOperations} />
          ) : null}
          {bodyText ? (
            <ConversationAuditMarkdown text={bodyText} threadId={props.threadId} workspace={props.workspace} />
          ) : hasInteractions || (props.message.localOperations?.length ?? 0) > 0 ? null : (
            <span style={{ fontStyle: 'italic', opacity: 0.7 }}>
              {attachmentCount > 0
                ? `用户上传了 ${attachmentCount} 个文件，未附带文本描述`
                : processRows.length > 0
                  ? "本条助手回复主要包含处理过程，未输出独立正文"
                  : "[无文本内容]"}
            </span>
          )}
          {turnOutcome && props.message.turnStatus !== "completed" ? <TranscriptTurnOutcomePanel outcome={turnOutcome} /> : null}
          {isAssistant && props.message.upstreamWaits?.length ? <ConversationUpstreamWaits waits={props.message.upstreamWaits} /> : null}
          {userInputRequests.map((request) => (
            <TranscriptUserInputRequestCard key={request.id} request={request} />
          ))}
          {steerEvents.length > 0 ? <TranscriptSteerEventList events={steerEvents} /> : null}
          <TranscriptAttachmentList
            attachments={props.message.attachments}
            threadId={props.threadId}
            workspace={props.workspace}
          />
          {isAssistant && fileChanges.length > 0 ? (
            <ConversationAuditArtifactFiles changes={fileChanges} threadId={props.threadId} />
          ) : null}
        </div>
        <TranscriptFeedbackBadges feedback={feedback} />
      </div>
      {isAssistant && timelineRows.length > 0 ? (
        <TranscriptProcessModal
          open={processModalOpen}
          onClose={() => setProcessModalOpen(false)}
          role={props.message.role}
          createdAt={props.message.createdAt}
          processRows={timelineRows}
          threadId={props.threadId}
          workspace={props.workspace}
        />
      ) : null}
      {isAssistant && instructionReads.length > 0 ? (
        <TranscriptInstructionReadModal
          open={instructionReadModalOpen}
          onClose={() => setInstructionReadModalOpen(false)}
          reads={instructionReads}
        />
      ) : null}
    </>
  );
}

function ConversationDetail(props: {
  detail: AdminConversationDetailResponse | null;
  loading: boolean;
  errorText: string;
  canHardDelete: boolean;
  hardDeleting: boolean;
  onHardDelete: (conversationId: string) => void;
}) {
  const modelLabel = useModelLabel();
  const [highlightedMessageId, setHighlightedMessageId] = useState("");
  const [feedbackExpanded, setFeedbackExpanded] = useState(false);
  const messageRefs = useRef(new Map<string, HTMLElement>());
  const conversationId = props.detail?.conversation.id ?? "";

  useEffect(() => {
    if (!conversationId) return;
    setFeedbackExpanded(false);
  }, [conversationId]);

  if (props.loading && !props.detail) {
    return <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}><Spin size="large" /></div>;
  }

  if (!props.detail) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'var(--admin-color-subtle)' }}>
        <Empty description="选择左侧会话查看完整记录" />
      </div>
    );
  }

  const { conversation, transcript } = props.detail;
  const hasMultipleFeedback = conversation.feedback.length > 1;
  const latestFeedback = conversation.feedback[0];
  const latestFeedbackText = (
    latestFeedback?.comment ||
    (latestFeedback?.type === "negative" ? "未填写反馈备注" : latestFeedback ? "用户标记这条回答有帮助" : "")
  ).trim();
  const latestFeedbackPreview = latestFeedbackText.length > 72 ? `${latestFeedbackText.slice(0, 71)}…` : latestFeedbackText;
  const agentModeLabel = conversationAgentModeLabel(conversation.agentMode);

  const transcriptLayout = layoutTranscript(transcript.messages, props.detail.localWorkspace?.events ?? []);
  const workspaceSummary = currentWorkspaceSummary(conversation.workspace || null, props.detail.localWorkspace);
  const feedbackByMessageId = new Map<string, AdminConversationFeedback[]>();
  for (const item of conversation.feedback) {
    if (!item.messageId) continue;
    feedbackByMessageId.set(item.messageId, [...(feedbackByMessageId.get(item.messageId) ?? []), item]);
  }
  const renderTranscriptMessage = (msg: AdminConversationTranscriptMessage) => (
    <TranscriptMessageBubble
      key={msg.id}
      message={msg}
      highlighted={highlightedMessageId === msg.id}
      threadId={conversation.id}
      workspace={conversation.workspace || null}
      feedback={feedbackByMessageId.get(msg.id)}
      onMount={(node) => {
        if (node) {
          messageRefs.current.set(msg.id, node);
        } else {
          messageRefs.current.delete(msg.id);
        }
      }}
    />
  );

  const focusFeedbackMessage = (messageId: string | null) => {
    if (!messageId) return;
    setHighlightedMessageId(messageId);
    // Messages on other branches mount only after their folded group opens.
    window.requestAnimationFrame(() => {
      messageRefs.current.get(messageId)?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Detail Header */}
      <div className="conversation-detail-header">
        <div className="conversation-detail-topline">
          <div className="conversation-detail-title-block">
            <h2 className="conversation-detail-title" title={conversation.title}>{conversation.title}</h2>
            <div className="conversation-detail-subtitle">
              {conversationChannelTargetLabel(conversation)} • {formatLocalDateTime(conversation.createdAt)}
            </div>
          </div>
          <div className="conversation-detail-tags">
            {conversation.audience === "brand_employee" ? (
              <Tag color="cyan">
                {conversation.user?.publicBrandName || "品牌"} · 品牌员工
              </Tag>
            ) : null}
            {conversation.channel ? <Tag color="cyan">{conversation.channel.label}</Tag> : null}
            {agentModeLabel ? (
              <Tag color="geekblue" title={conversationAgentModeTitle(conversation.agentMode)}>
                智能体：{agentModeLabel}
              </Tag>
            ) : null}
            {conversation.enabledSkillNames.map((skillName) => (
              <Tag key={skillName} color="blue">{skillName}</Tag>
            ))}
            <Tag color={conversationStatusColor(conversation.status)}>
              {conversation.status === "archived" ? "已归档" : "正常会话"}
            </Tag>
            <Tag>{modelLabel(conversation.model)}</Tag>
            {props.canHardDelete ? (
              <Button
                danger
                type="text"
                size="small"
                className="conversation-detail-hard-delete"
                icon={<Trash2 size={14} />}
                loading={props.hardDeleting}
                title="永久删除会话"
                aria-label="永久删除会话"
                onClick={() => props.onHardDelete(conversation.id)}
              />
            ) : null}
          </div>
        </div>
        
        <div className="conversation-detail-metrics">
          <div className="conversation-detail-metric">
            <MessageSquareText size={14} />
            <span>{conversation.metrics.messageCount} 条消息</span>
          </div>
          <div className="conversation-detail-metric">
            <Paperclip size={14} />
            <span>用户上传 {conversation.metrics.userAttachmentCount} 个文件</span>
          </div>
          <div className="conversation-detail-metric">
            <Activity size={14} />
            <span>{conversation.feedbackSummary.positive} 赞 / {conversation.feedbackSummary.negative} 踩</span>
          </div>
          <div
            className={`conversation-detail-metric conversation-detail-workspace ${workspaceSummary.local ? "is-local" : ""}`}
            title={workspaceSummary.title}
          >
            {workspaceSummary.local ? <Folder size={14} /> : <HardDrive size={14} />}
            <span>{workspaceSummary.label}</span>
            {workspaceSummary.local ? (
              <i className={`admin-local-online-dot ${workspaceSummary.online ? "is-online" : "is-offline"}`} aria-label={workspaceSummary.online ? "电脑在线" : "电脑离线"} />
            ) : null}
          </div>
          {conversation.channel ? (
            <div className="conversation-detail-metric">
              <Network size={14} />
              <span>{conversation.channel.integrationName || conversation.channel.botName || conversation.channel.type}</span>
            </div>
          ) : null}
        </div>

        {conversation.channel?.type === "zendesk" ? (
          <div className="conversation-zendesk-requester-strip">
            <span className="conversation-zendesk-requester-label">Zendesk 请求者</span>
            <span className="conversation-zendesk-requester-value">
              {compactFieldValue(conversation.channel.externalUserName || conversation.channel.externalUserId)}
            </span>
            <span className="conversation-zendesk-requester-label">组织</span>
            <span className="conversation-zendesk-requester-value">
              {compactFieldValue(conversation.channel.requesterOrganization)}
            </span>
            <span className="conversation-zendesk-requester-label">Country/Region</span>
            <span className="conversation-zendesk-requester-value">
              {compactFieldValue(conversation.channel.requesterCountryRegion)}
            </span>
          </div>
        ) : conversation.channel?.type === "action_connector" ? (
          <div className="conversation-channel-section conversation-channel-section--compact">
            <div className="conversation-channel-title-row">
              <span className="conversation-channel-title">外部来源</span>
              <Tag color="cyan">{conversationChannelBadgeLabel(conversation.channel)}</Tag>
            </div>
            <div className="conversation-channel-compact-grid">
              <div>
                <span className="field-label">来源</span>
                <p title={conversationActionConnectorSourceLabel(conversation.channel)}>
                  {compactFieldValue(conversationActionConnectorSourceLabel(conversation.channel))}
                </p>
              </div>
              <div>
                <span className="field-label">用户</span>
                <p title={conversation.channel.sourceUserDisplayName || conversation.channel.externalUserName || conversation.channel.externalUserId || ""}>
                  {compactFieldValue(conversation.channel.sourceUserDisplayName || conversation.channel.externalUserName || conversation.channel.externalUserId)}
                </p>
              </div>
              <div>
                <span className="field-label">Connector</span>
                <p title={conversation.channel.integrationName || conversation.channel.botName || ""}>
                  {compactFieldValue(conversation.channel.integrationName || conversation.channel.botName)}
                </p>
              </div>
              <div>
                <span className="field-label">Agent Mode</span>
                <p title={conversationAgentModeTitle(conversation.agentMode) || conversation.channel.agentModeId || ""}>
                  {compactFieldValue(agentModeLabel || conversation.channel.agentModeId)}
                </p>
              </div>
              <div>
                <span className="field-label">最近消息时间</span>
                <p>{formatLocalDateTime(conversation.channel.lastMessageAt || conversation.updatedAt)}</p>
              </div>
            </div>
            <details className="conversation-channel-debug">
              <summary>调试信息</summary>
              <div className="conversation-channel-debug-grid">
                <div>
                  <span className="field-label">{conversationChannelConversationFieldLabel(conversation.channel)}</span>
                  <p>{compactFieldValue(conversation.channel.externalConversationId)}</p>
                </div>
                <div>
                  <span className="field-label">{conversationChannelMessageFieldLabel(conversation.channel)}</span>
                  <p>{compactFieldValue(conversation.channel.lastExternalMessageId)}</p>
                </div>
                <div>
                  <span className="field-label">实例 ID</span>
                  <p>{compactFieldValue(conversation.channel.sourceInstanceId)}</p>
                </div>
                <div>
                  <span className="field-label">来源系统</span>
                  <p>{compactFieldValue(conversation.channel.sourceSystem ? formatSourceSystemLabel(conversation.channel.sourceSystem) : null)}</p>
                </div>
                <div>
                  <span className="field-label">Connector ID</span>
                  <p>{compactFieldValue(conversation.channel.integrationInstanceId)}</p>
                </div>
                <div>
                  <span className="field-label">本地 IP</span>
                  <p>{compactListValue(conversation.channel.sourceLocalIPs)}</p>
                </div>
              </div>
            </details>
          </div>
        ) : conversation.channel ? (
          <div className="conversation-channel-section">
            <div className="conversation-channel-title-row">
              <span className="conversation-channel-title">{conversation.channel.label || "外部渠道"}</span>
              <Tag color={conversation.channel.type === "zendesk" ? "blue" : "cyan"}>
                {conversationChannelBadgeLabel(conversation.channel)}
              </Tag>
            </div>
            <div className="conversation-channel-grid">
              <div>
                <span className="field-label">{conversationChannelUserFieldLabel(conversation.channel)}</span>
                <p>{conversation.channel.externalUserName || conversation.channel.externalUserId || "-"}</p>
              </div>
              <div>
                <span className="field-label">{conversationChannelConversationFieldLabel(conversation.channel)}</span>
                <p>
                  {conversation.channel.type === "zendesk" && conversation.channel.externalConversationId
                    ? `#${conversation.channel.externalConversationId}`
                    : conversation.channel.externalGroupName || conversation.channel.externalConversationId || "-"}
                </p>
              </div>
              <div>
                <span className="field-label">{conversationChannelBotFieldLabel(conversation.channel)}</span>
                <p>{conversation.channel.botName || conversation.channel.integrationName || "-"}</p>
              </div>
              <div>
                <span className="field-label">Agent Mode</span>
                <p title={conversationAgentModeTitle(conversation.agentMode) || conversation.channel.agentModeId || ""}>
                  {agentModeLabel || conversation.channel.agentModeId || "-"}
                </p>
              </div>
              <div>
                <span className="field-label">{conversationChannelMessageFieldLabel(conversation.channel)}</span>
                <p>{conversation.channel.lastExternalMessageId || "-"}</p>
              </div>
              <div>
                <span className="field-label">最近消息时间</span>
                <p>{formatLocalDateTime(conversation.channel.lastMessageAt || conversation.updatedAt)}</p>
              </div>
            </div>
          </div>
        ) : null}

        {conversation.feedback.length > 0 ? (
          <div className="conversation-feedback-section">
            <div className="conversation-feedback-summary">
              <div className="conversation-feedback-summary-main">
                <div className="conversation-feedback-title-row">
                  <span className="conversation-feedback-title">回答反馈</span>
                  <span className="conversation-feedback-caption">
                    共 {conversation.feedbackSummary.total} 条，最近更新于{" "}
                    {formatLocalDateTime(conversation.feedbackSummary.latestAt || conversation.updatedAt)}
                  </span>
                </div>
                <div className="conversation-feedback-badges">
                  <Tag color="success" icon={<ThumbsUp size={12} />}>
                    {conversation.feedbackSummary.positive} 赞
                  </Tag>
                  <Tag color="error" icon={<ThumbsDown size={12} />}>
                    {conversation.feedbackSummary.negative} 踩
                  </Tag>
                </div>
                {latestFeedbackPreview ? (
                  <div className="conversation-feedback-preview">最新反馈：{latestFeedbackPreview}</div>
                ) : null}
              </div>
              <Button
                type="link"
                className="conversation-feedback-toggle"
                onClick={() => setFeedbackExpanded((prev) => !prev)}
              >
                {feedbackExpanded
                  ? "收起反馈"
                  : hasMultipleFeedback
                    ? `展开 ${conversation.feedback.length} 条反馈`
                    : "展开反馈"}
              </Button>
            </div>
            {feedbackExpanded ? (
              <div className="conversation-feedback-list conversation-feedback-list-expanded">
                {conversation.feedback.map((item) => (
                  <div key={item.id} className="conversation-feedback-card">
                    <div className="conversation-feedback-card-meta">
                      <Tag color={feedbackColor(item.type)} icon={item.type === "positive" ? <ThumbsUp size={12} /> : <ThumbsDown size={12} />}>
                        {feedbackLabel(item.type)}
                      </Tag>
                      <span className="conversation-feedback-card-time">
                        {formatLocalDateTime(item.updatedAt || item.createdAt)}
                      </span>
                      {item.messageId ? (
                        <Button size="small" type="link" onClick={() => focusFeedbackMessage(item.messageId)}>
                          定位回答
                        </Button>
                      ) : null}
                    </div>
                    <div className="conversation-feedback-card-body">
                      {item.comment || (item.type === "negative" ? "未填写反馈备注" : "用户标记这条回答有帮助")}
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Messages Area */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '24px 10%', background: '#f9fafb' }}>
        <ConversationSendFailures failures={props.detail.sendFailures ?? []} />
        {transcript.messages.length === 0 ? (
           <Empty description={(props.detail.sendFailures ?? []).length > 0 ? "用户的消息没有成功发出，原因见上方发送失败记录" : "暂无消息内容"} />
        ) : (
          transcriptLayout.map((item) => item.kind === "message" ? renderTranscriptMessage(item.message) : item.kind === "local-event" ? (
            <TranscriptLocalEventRow key={item.event.id} threadId={conversation.id} event={item.event} />
          ) : (
            <TranscriptAlternateBranches
              key={`alternates-${item.anchorId ?? "unanchored"}`}
              messages={item.messages}
              forceOpen={item.messages.some((message) => message.id === highlightedMessageId)}
              renderMessage={renderTranscriptMessage}
            />
          ))
        )}
      </div>
    </div>
  );
}

function ConversationWorkspace() {
  const auth = useAuth();
  const canHardDeleteConversation = auth.user?.role === "super_admin";
  const [initialHashState] = useState(readConversationAuditHashState);
  const [query, setQuery] = useState(initialHashState.query);
  const [sourceFilter, setSourceFilter] = useState<AdminConversationSourceFilter>("all");
  const [statusFilter, setStatusFilter] = useState<AdminConversationStatusFilter>("all");
  const [feedbackFilter, setFeedbackFilter] = useState<AdminConversationFeedbackFilter>("all");
  const [sort, setSort] = useState<AdminConversationSort>("updated_desc");
  const [page, setPage] = useState(1);
  const [listRefreshToken, setListRefreshToken] = useState(0);
  
  const [listLoading, setListLoading] = useState(true);
  const [listData, setListData] = useState<AdminConversationListResponse | null>(null);
  const [listError, setListError] = useState("");
  
  const [selectedId, setSelectedId] = useState(initialHashState.conversationId);
  const [detailData, setDetailData] = useState<AdminConversationDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [hardDeletingId, setHardDeletingId] = useState("");

  const deferredQuery = useDeferredValue(query.trim());

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleHashChange = () => {
      const next = readConversationAuditHashState();
      if (next.query) {
        setQuery(next.query);
        setPage(1);
      }
      if (next.conversationId) {
        setSelectedId(next.conversationId);
      }
    };
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, []);

  useEffect(() => {
    let active = true;
    setListLoading(true);
    setListError("");
    fetchAdminConversationAuditList({
      query: deferredQuery || undefined,
      source: sourceFilter,
      status: statusFilter,
      feedback: feedbackFilter,
      sort,
      page,
      pageSize: 20
    })
      .then(res => active && setListData(res))
      .catch((error) => {
        if (!active) return;
        setListData(null);
        setListError(error instanceof Error && error.message ? error.message : "请稍后重试");
      })
      .finally(() => active && setListLoading(false));
    return () => { active = false; };
  }, [deferredQuery, sourceFilter, statusFilter, feedbackFilter, sort, page, listRefreshToken]);

  useEffect(() => {
    if (!selectedId) return;
    let active = true;
    setDetailLoading(true);
    fetchAdminConversationAuditDetail(selectedId)
      .then(res => active && setDetailData(res))
      .finally(() => active && setDetailLoading(false));
    return () => { active = false; };
  }, [selectedId]);

  const handleHardDeleteConversation = async (conversationId: string) => {
    const confirmed = await openWarningConfirm({
      title: "永久删除会话",
      content: "将永久删除该会话、消息、附件和工作区文件，删除后管理后台也无法查看。",
      description: "此操作不可恢复，只建议用于合规清理或误建测试数据。",
      okText: "永久删除",
      dangerLevel: "danger"
    });
    if (!confirmed) return;

    setHardDeletingId(conversationId);
    try {
      await hardDeleteAdminConversation(conversationId);
      if (selectedId === conversationId) {
        setSelectedId("");
        setDetailData(null);
      }
      setListRefreshToken((value) => value + 1);
    } catch (error) {
      Modal.error({
        title: "永久删除失败",
        content: error instanceof Error ? error.message : "请稍后重试",
        centered: true
      });
    } finally {
      setHardDeletingId("");
    }
  };

  return (
    <div className="admin-split-layout">
      {/* Master List */}
      <div className="admin-split-master">
        <div style={{ padding: '16px', borderBottom: '1px solid var(--admin-color-border)' }}>
          <Input 
            prefix={<Search size={14} />} 
            placeholder="搜索会话..." 
            value={query}
            onChange={e => setQuery(e.target.value)}
            style={{ marginBottom: 12 }}
          />
          <Space wrap size={[8, 8]} style={{ width: '100%' }}>
            <Select
              size="small"
              value={sourceFilter}
              options={SOURCE_OPTIONS}
              onChange={(value) => {
                setSourceFilter(value);
                setPage(1);
              }}
              style={{ width: 128 }}
            />
            <Select
              size="small"
              value={statusFilter}
              options={STATUS_OPTIONS}
              onChange={(value) => {
                setStatusFilter(value);
                setPage(1);
              }}
              style={{ width: 96 }}
            />
            <Select
              size="small"
              value={feedbackFilter}
              options={FEEDBACK_OPTIONS}
              onChange={(value) => {
                setFeedbackFilter(value);
                setPage(1);
              }}
              style={{ width: 96 }}
            />
            <Select size="small" value={sort} options={SORT_OPTIONS} onChange={setSort} style={{ width: 96 }} />
          </Space>
        </div>
        
        <div className="admin-master-list">
          {listLoading ? <Spin style={{ margin: 'auto', padding: 24 }} /> : 
           listError ? (
             <Alert
               type="error"
               showIcon
               message="会话列表加载失败"
               description={listError.slice(0, 200)}
               action={<Button size="small" onClick={() => setListRefreshToken((value) => value + 1)}>重试</Button>}
               style={{ margin: 16 }}
             />
           ) :
           listData?.conversations.length === 0 ? <Empty style={{ margin: 'auto' }} /> :
           listData?.conversations.map((conv) => {
             const enabledSkillNames = conv.enabledSkillNames ?? [];
             const skillSummaryLabel = conversationSkillSummaryLabel(enabledSkillNames);
             return (
               <button
                 key={conv.id}
                 className={`admin-master-item ${selectedId === conv.id ? 'active' : ''}`}
                 onClick={() => setSelectedId(conv.id)}
               >
                 <div className="admin-master-header">
                   <span className="admin-master-title">{conv.title}</span>
                   <span className="admin-master-time">{formatListTimestamp(conv.updatedAt)}</span>
                 </div>
                 <div className="admin-master-preview">
                   {plainTextPreview(conv.preview.latestText || conv.preview.firstUserText) || "无预览"}
                 </div>
                 <div className="conversation-master-meta">
                   <Badge status={conv.status === 'archived' ? 'default' : 'processing'} />
                   <span className="conversation-master-meta-text">{conversationSourceAudienceLabel(conv)}</span>
                   <span className="conversation-master-meta-text conversation-master-target" title={conversationChannelTargetLabel(conv)}>
                     {conversationChannelTargetLabel(conv)}
                   </span>
                   {conv.channel ? (
                     <span className="conversation-master-channel">
                       <Network size={11} />
                       {conv.channel.label}
                     </span>
                   ) : null}
                   {skillSummaryLabel ? (
                     <span className="conversation-master-skill">
                       <Package size={11} />
                       {skillSummaryLabel}
                     </span>
                   ) : null}
                   {conv.metrics.userAttachmentCount > 0 ? (
                     <span className="conversation-master-meta-chip">
                       <Paperclip size={11} />
                       {conv.metrics.userAttachmentCount} 个文件
                     </span>
                   ) : null}
                   {conv.feedbackSummary.total > 0 ? (
                     <span className="conversation-master-meta-text">
                       {conv.feedbackSummary.positive} 赞 / {conv.feedbackSummary.negative} 踩
                     </span>
                   ) : null}
                 </div>
               </button>
             );
           })}
        </div>
        <div style={{ padding: '8px 16px', borderTop: '1px solid var(--admin-color-border)', textAlign: 'center' }}>
          <Pagination simple current={page} total={listData?.page.totalItems || 0} pageSize={20} onChange={setPage} />
        </div>
      </div>

      {/* Detail View */}
      <div className="admin-split-detail">
        <ConversationDetail
          detail={detailData}
          loading={detailLoading}
          errorText=""
          canHardDelete={canHardDeleteConversation}
          hardDeleting={hardDeletingId === detailData?.conversation.id}
          onHardDelete={(conversationId) => {
            void handleHardDeleteConversation(conversationId);
          }}
        />
      </div>
    </div>
  );
}

const API_STATUS_OPTIONS: Array<{ value: AdminApiAuditResultFilter; label: string }> = [
  { value: "all", label: "全部结果" },
  { value: "success", label: "请求成功" },
  { value: "failed", label: "请求失败" }
];

const API_SORT_OPTIONS: Array<{ value: AdminApiAuditSort; label: string }> = [
  { value: "created_desc", label: "最近调用" },
  { value: "tokens_desc", label: "消耗 Token 最多" },
  { value: "latency_desc", label: "耗时最长" }
];

function ApiAuditWorkspace() {
  const modelLabel = useModelLabel();
  const [query, setQuery] = useState("");
  const [resultFilter, setResultFilter] = useState<AdminApiAuditResultFilter>("all");
  const [sort, setSort] = useState<AdminApiAuditSort>("created_desc");
  const [page, setPage] = useState(1);
  
  const [listLoading, setListLoading] = useState(true);
  const [listData, setListData] = useState<AdminApiAuditListResponse | null>(null);
  
  const [selectedId, setSelectedId] = useState("");
  const [detailData, setDetailData] = useState<AdminApiAuditDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const deferredQuery = useDeferredValue(query.trim());

  useEffect(() => {
    let active = true;
    setListLoading(true);
    fetchAdminApiAuditList({ query: deferredQuery || undefined, result: resultFilter === "all" ? undefined : resultFilter, sort, page, pageSize: 20 })
      .then(res => active && setListData(res))
      .finally(() => active && setListLoading(false));
    return () => { active = false; };
  }, [deferredQuery, resultFilter, sort, page]);

  useEffect(() => {
    if (!selectedId) return;
    let active = true;
    setDetailLoading(true);
    fetchAdminApiAuditDetail(selectedId)
      .then(res => active && setDetailData(res))
      .finally(() => active && setDetailLoading(false));
    return () => { active = false; };
  }, [selectedId]);

  return (
    <div className="admin-split-layout">
      {/* Master List */}
      <div className="admin-split-master">
        <div style={{ padding: '16px', borderBottom: '1px solid var(--admin-color-border)' }}>
          <Input 
            prefix={<Search size={14} />} 
            placeholder="搜索调用 IP、模型或 ID..." 
            value={query}
            onChange={e => setQuery(e.target.value)}
            style={{ marginBottom: 12 }}
          />
          <Space style={{ width: '100%', justifyContent: 'space-between' }}>
            <Select size="small" value={resultFilter} options={API_STATUS_OPTIONS} onChange={setResultFilter} style={{ width: 100 }} />
            <Select size="small" value={sort} options={API_SORT_OPTIONS} onChange={setSort} style={{ width: 100 }} />
          </Space>
        </div>
        
        <div className="admin-master-list">
          {listLoading ? <Spin style={{ margin: 'auto', padding: 24 }} /> : 
           listData?.records.length === 0 ? <Empty style={{ margin: 'auto' }} /> :
           listData?.records.map(rec => (
             <button 
               key={rec.id}
               className={`admin-master-item ${selectedId === rec.id ? 'active' : ''}`}
               onClick={() => setSelectedId(rec.id)}
             >
               <div className="admin-master-header">
                 <span className="admin-master-title">{modelLabel(rec.model)}</span>
                 <span className="admin-master-time">{formatLocalDateTime(rec.createdAt).split(' ')[1]}</span>
               </div>
               <div className="admin-master-preview" style={{ fontFamily: 'monospace' }}>
                 {rec.preview.prompt || "<无请求数据>"}
               </div>
               <div style={{ marginTop: 6, display: 'flex', gap: 6, alignItems: 'center' }}>
                 <Badge status={rec.status.result === 'success' ? 'success' : 'error'} />
                 <span style={{ fontSize: 11, opacity: selectedId === rec.id ? 0.8 : 0.5 }}>{rec.clientIp || "Internal"} • {rec.metrics.totalTokens} Tk</span>
               </div>
             </button>
           ))}
        </div>
        <div style={{ padding: '8px 16px', borderTop: '1px solid var(--admin-color-border)', textAlign: 'center' }}>
          <Pagination simple current={page} total={listData?.page.totalItems || 0} pageSize={20} onChange={setPage} />
        </div>
      </div>

      {/* Detail View */}
      <div className="admin-split-detail">
        <ApiAuditDetail detail={detailData} loading={detailLoading} />
      </div>
    </div>
  );
}

function ApiAuditDetail(props: { detail: AdminApiAuditDetailResponse | null; loading: boolean }) {
  const modelLabel = useModelLabel();
  if (props.loading && !props.detail) {
    return <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}><Spin size="large" /></div>;
  }
  if (!props.detail) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'var(--admin-color-subtle)' }}>
        <Empty description="选择左侧记录查看完整 API 详情" />
      </div>
    );
  }

  const { record } = props.detail;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ padding: '20px 24px', borderBottom: '1px solid var(--admin-color-border)', background: 'var(--admin-color-surface)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
          <div>
            <h2 style={{ fontSize: 20, fontWeight: 600, margin: '0 0 4px 0' }}>API: {record.id.slice(0, 8)}...</h2>
            <div style={{ color: 'var(--admin-color-subtle)', fontSize: 13 }}>
              {formatLocalDateTime(record.createdAt)} • IP: {record.clientIp || "Unknown"}
            </div>
          </div>
          <Space>
            <Tag color={record.status.result === "success" ? "success" : "error"}>{record.status.result}</Tag>
            <Tag color={record.status.delivery === "delivered" ? "success" : "warning"}>{record.status.delivery}</Tag>
            <Tag>{modelLabel(record.model)}</Tag>
          </Space>
        </div>
        
        <div style={{ display: 'flex', gap: 24, fontSize: 13, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--admin-color-subtle)' }}>
            <Activity size={14} />
            <span>输入: {record.metrics.inputTokens} | 输出: {record.metrics.outputTokens}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--admin-color-subtle)' }}>
            <Clock3 size={14} />
             <span>首字准备: {record.metrics.responseReadyMs ? `${record.metrics.responseReadyMs}ms` : 'N/A'}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--admin-color-subtle)' }}>
            <HardDrive size={14} />
            <span>预估成本: {formatUsdAmount(record.metrics.estimatedCost)}</span>
          </div>
        </div>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '24px', background: '#f9fafb' }}>
        <div style={{ marginBottom: 24 }}>
          <Typography.Title level={5} style={{ fontSize: 14 }}>Prompt / Request</Typography.Title>
          <div style={{ background: '#282c34', color: '#abb2bf', padding: 16, borderRadius: 8, fontFamily: 'monospace', whiteSpace: 'pre-wrap', wordBreak: 'break-all', fontSize: 13 }}>
            {record.preview.prompt || "<无请求数据>"}
          </div>
        </div>
        
        <div style={{ marginBottom: 24 }}>
          <Typography.Title level={5} style={{ fontSize: 14 }}>Response / Latest Message</Typography.Title>
          <div style={{ background: '#f1f3f5', padding: 16, borderRadius: 8, whiteSpace: 'pre-wrap', wordBreak: 'break-all', border: '1px solid var(--admin-color-border)', fontSize: 14 }}>
            {record.preview.latest || "<无响应数据>"}
          </div>
        </div>

        {record.errorMessage && (
           <div style={{ marginBottom: 24 }}>
            <Typography.Title level={5} style={{ fontSize: 14 }} type="danger">Error Message</Typography.Title>
            <Alert type="error" message={record.errorMessage} />
          </div>
        )}
      </div>
    </div>
  );
}

function aiReviewStatusLabel(status: AdminAiResponseReviewRecord["effectiveStatus"]): string {
  if (status === "submitted") return "已评分";
  if (status === "overdue") return "逾期未评分";
  if (status === "cancelled") return "已取消";
  return "未评分";
}

function aiReviewStatusColor(status: AdminAiResponseReviewRecord["effectiveStatus"]): string {
  if (status === "submitted") return "success";
  if (status === "overdue") return "error";
  if (status === "cancelled") return "default";
  return "processing";
}

function aiReviewReviewerLabel(review: AdminAiResponseReviewRecord): string {
  return review.reviewerDisplayName || review.reviewerEmail || review.reviewerDingTalkUserId || "未识别处理人";
}

function aiReviewFilterLabel(filter: AdminAiResponseReviewFilter): string {
  return AI_REVIEW_FILTER_OPTIONS.find((item) => item.value === filter)?.label ?? "全部任务";
}

function aiReviewSortLabel(sort: string | undefined): string {
  if (sort === "due_asc") return "截止时间最近优先";
  if (sort === "overdue_desc") return "逾期最久优先";
  if (sort === "submitted_desc") return "最近评分优先";
  if (sort === "score_asc") return "低分优先";
  return "最新创建优先";
}

function aiReviewTodoStatusLabel(status: string | undefined): string {
  if (status === "completed") return "钉钉待办已完成";
  if (status === "created") return "钉钉待办已创建";
  if (status === "complete_failed") return "钉钉待办完成失败";
  if (status === "failed") return "钉钉待办失败";
  return "钉钉待办未创建";
}

function aiReviewTodoStatusColor(status: string | undefined): string {
  if (status === "completed") return "success";
  if (status === "created") return "processing";
  if (status === "failed" || status === "complete_failed") return "error";
  return "default";
}

function AiReviewWorkspace() {
  const [query, setQuery] = useState(() => readConversationAuditHashState().query);
  const [filter, setFilter] = useState<AdminAiResponseReviewFilter>("all");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<AdminAiResponseReviewListResponse | null>(null);
  const deferredQuery = useDeferredValue(query.trim());

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchAdminAiResponseReviewList({
      query: deferredQuery || undefined,
      source: "zendesk",
      filter,
      page,
      pageSize: 20
    })
      .then((response) => active && setData(response))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [deferredQuery, filter, page]);

  const summary = data?.summary;
  const activeFilterLabel = aiReviewFilterLabel(filter);
  const applyFilter = (nextFilter: AdminAiResponseReviewFilter) => {
    setFilter(nextFilter);
    setPage(1);
  };
  const summaryCards: Array<{
    filter: AdminAiResponseReviewFilter;
    label: string;
    value: ReactNode;
    hint: string;
    tone?: "default" | "warning" | "danger";
    disabled?: boolean;
  }> = [
    {
      filter: "all",
      label: "必评任务",
      value: summary?.total ?? 0,
      hint: "全部必评任务"
    },
    {
      filter: "unreviewed",
      label: "未评分",
      value: summary?.unreviewed ?? 0,
      hint: "包含逾期未评分",
      tone: (summary?.unreviewed ?? 0) > 0 ? "warning" : "default"
    },
    {
      filter: "overdue_unreviewed",
      label: "逾期未评分",
      value: summary?.overdue ?? 0,
      hint: "超过截止时间仍未评分",
      tone: (summary?.overdue ?? 0) > 0 ? "danger" : "default"
    },
    {
      filter: "submitted",
      label: "已评分",
      value: summary?.submitted ?? 0,
      hint: "已提交评分"
    },
    {
      filter: "submitted",
      label: "平均分",
      value: summary?.averageScore ?? "-",
      hint: "仅统计已评分任务",
      disabled: true
    },
    {
      filter: "low_score",
      label: "低分任务",
      value: summary?.lowScoreCount ?? 0,
      hint: "评分 <= 3",
      tone: (summary?.lowScoreCount ?? 0) > 0 ? "danger" : "default"
    },
    {
      filter: "lowest_score",
      label: "最低分",
      value: summary?.lowestScore ? `${summary.lowestScore}/5` : "-",
      hint: summary?.lowestScore ? `${summary.lowestScoreCount} 个 case` : "暂无已评分任务",
      tone: summary?.lowestScore && summary.lowestScore <= 3 ? "danger" : "default"
    }
  ];

  return (
    <div className="admin-page-container" style={{ minHeight: 0, overflow: "auto" }}>
      <div className="admin-page-header" style={{ marginBottom: 8 }}>
        <div>
          <h1 className="admin-page-title">Zendesk AI评分</h1>
          <p className="admin-page-desc">追踪 Zendesk AI 写入后的必评任务，优先处理未评分和低分 case。</p>
        </div>
        <Button icon={<RefreshCcw size={14} />} onClick={() => setPage(1)} disabled={loading}>
          刷新
        </Button>
      </div>

      <div className="conversation-audit-summary-grid" style={{ marginBottom: 12 }}>
        {summaryCards.map((card) => (
          <button
            key={`${card.label}-${card.filter}`}
            type="button"
            className={[
              "conversation-audit-summary-card",
              card.disabled ? "" : "conversation-audit-summary-action",
              !card.disabled && filter === card.filter ? "active" : "",
              card.tone === "danger" ? "danger" : "",
              card.tone === "warning" ? "warning" : ""
            ].filter(Boolean).join(" ")}
            disabled={card.disabled}
            onClick={() => !card.disabled && applyFilter(card.filter)}
          >
            <span>{card.label}</span>
            <strong>{card.value}</strong>
            <em>{card.hint}</em>
          </button>
        ))}
      </div>

      <div className="admin-split-master" style={{ width: "100%", minHeight: 0 }}>
        <div style={{ padding: "16px", borderBottom: "1px solid var(--admin-color-border)" }}>
          <Input
            prefix={<Search size={14} />}
            placeholder="搜索 ticket、处理人、建议..."
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(1);
            }}
            style={{ marginBottom: 12 }}
          />
          <Space wrap>
            <Select
              size="small"
              value={filter}
              options={AI_REVIEW_FILTER_OPTIONS}
              onChange={(value) => {
                applyFilter(value);
              }}
              style={{ width: 168 }}
            />
            <Tag color={filter === "all" ? "default" : "blue"}>当前筛选：{activeFilterLabel}</Tag>
            {data?.filters.sort ? (
              <span className="conversation-master-meta-text">自动排序：{aiReviewSortLabel(data.filters.sort)}</span>
            ) : null}
          </Space>
        </div>

        <div className="admin-master-list" style={{ maxHeight: "none" }}>
          {loading ? (
            <Spin style={{ margin: "auto", padding: 24 }} />
          ) : data?.reviews.length === 0 ? (
            <Empty style={{ margin: "auto" }} description="暂无评分任务" />
          ) : (
            data?.reviews.map((review) => (
              <article key={review.id} className="admin-master-item" style={{ cursor: "default" }}>
                <div className="admin-master-header">
                  <span className="admin-master-title">Zendesk #{review.ticketId || "-"} · {review.ticketSubject || "Untitled ticket"}</span>
                  <span className="admin-master-time">{formatLocalDateTime(review.createdAt)}</span>
                </div>
                <div className="conversation-master-meta">
                  <Tag color={aiReviewStatusColor(review.effectiveStatus)}>{aiReviewStatusLabel(review.effectiveStatus)}</Tag>
                  <span className="conversation-master-meta-text">{aiReviewReviewerLabel(review)}</span>
                  {review.score ? (
                    <span className="conversation-master-meta-chip">
                      <Star size={11} />
                      {review.score}/5
                    </span>
                  ) : null}
                  {review.dueAt ? (
                    <span className="conversation-master-meta-text">
                      {review.status === "submitted" && review.submittedAt
                        ? `评分 ${formatLocalDateTime(review.submittedAt)}`
                        : `截止 ${formatLocalDateTime(review.dueAt)}`}
                    </span>
                  ) : null}
                  {review.notificationStatus === "failed" ? (
                    <Tag color="error">钉钉个人通知失败</Tag>
                  ) : null}
                  <Tag color={aiReviewTodoStatusColor(review.dingtalkTodoStatus)}>
                    {aiReviewTodoStatusLabel(review.dingtalkTodoStatus)}
                  </Tag>
                </div>
                {review.dingtalkTodoError ? (
                  <div className="admin-master-preview" style={{ WebkitLineClamp: 2 }}>
                    待办错误：{review.dingtalkTodoError}
                  </div>
                ) : null}
                {review.suggestion ? (
                  <div className="admin-master-preview" style={{ WebkitLineClamp: 3 }}>
                    {typeof review.score === "number" && review.score <= 3 ? "低分原因/改进建议：" : "改进建议："}
                    {review.suggestion}
                  </div>
                ) : typeof review.score === "number" && review.score <= 3 ? (
                  <div className="admin-master-preview" style={{ WebkitLineClamp: 2 }}>
                    低分原因/改进建议：历史低分记录未填写
                  </div>
                ) : null}
                <Space size="small" style={{ marginTop: 8 }}>
                  {review.reviewUrl ? (
                    <Button size="small" href={review.reviewUrl} target="_blank" rel="noreferrer">
                      打开评分页
                    </Button>
                  ) : null}
                  {review.ticketUrl ? (
                    <Button size="small" href={review.ticketUrl} target="_blank" rel="noreferrer">
                      Zendesk
                    </Button>
                  ) : null}
                  {review.threadId ? (
                    <Button
                      size="small"
                      onClick={() => {
                        window.location.hash = `#admin/conversations?conversation=${encodeURIComponent(review.threadId || "")}`;
                      }}
                    >
                      对话记录
                    </Button>
                  ) : null}
                </Space>
              </article>
            ))
          )}
        </div>
        <div style={{ padding: "8px 16px", borderTop: "1px solid var(--admin-color-border)", textAlign: "center" }}>
          <Pagination simple current={page} total={data?.page.totalItems || 0} pageSize={20} onChange={setPage} />
        </div>
      </div>
    </div>
  );
}

function ConversationRecoveryWorkspace() {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<AdminConversationRecoveryStatusFilter>("all");
  const [page, setPage] = useState(1);
  const [refreshToken, setRefreshToken] = useState(0);
  const [listLoading, setListLoading] = useState(true);
  const [listData, setListData] = useState<AdminConversationRecoveryListResponse | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [detailData, setDetailData] = useState<AdminConversationRecoveryDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [errorText, setErrorText] = useState("");

  const deferredQuery = useDeferredValue(query.trim());

  useEffect(() => {
    let active = true;
    setListLoading(true);
    setErrorText("");
    fetchAdminConversationRecoveryList({
      query: deferredQuery || undefined,
      status: statusFilter,
      page,
      pageSize: 20
    })
      .then((res) => {
        if (!active) return;
        setListData(res);
        if (!selectedId && res.cases[0]?.id) {
          setSelectedId(res.cases[0].id);
        }
      })
      .catch((error) => {
        if (active) setErrorText(error instanceof Error ? error.message : "加载体验跟进记录失败");
      })
      .finally(() => active && setListLoading(false));
    return () => { active = false; };
  }, [deferredQuery, page, refreshToken, selectedId, statusFilter]);

  useEffect(() => {
    if (!selectedId) {
      setDetailData(null);
      return;
    }
    let active = true;
    setDetailLoading(true);
    setErrorText("");
    fetchAdminConversationRecoveryDetail(selectedId)
      .then((res) => active && setDetailData(res))
      .catch((error) => {
        if (active) {
          setErrorText(error instanceof Error ? error.message : "加载体验跟进详情失败");
          setDetailData(null);
        }
      })
      .finally(() => active && setDetailLoading(false));
    return () => { active = false; };
  }, [selectedId]);

  const handleCaseUpdated = (nextCase: AdminConversationRecoveryCase) => {
    setDetailData((prev) => prev ? { ...prev, case: nextCase } : prev);
    setListData((prev) => prev
      ? {
          ...prev,
          cases: prev.cases.map((item) => item.id === nextCase.id ? nextCase : item)
        }
      : prev
    );
    setRefreshToken((value) => value + 1);
  };

  return (
    <div className="admin-split-layout">
      <div className="admin-split-master">
        <div style={{ padding: "16px", borderBottom: "1px solid var(--admin-color-border)" }}>
          <Input
            prefix={<Search size={14} />}
            placeholder="搜索用户、问题、Thread 或错误..."
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(1);
            }}
            style={{ marginBottom: 12 }}
          />
          <Space style={{ width: "100%", justifyContent: "space-between" }}>
            <Select
              size="small"
              value={statusFilter}
              options={RECOVERY_STATUS_OPTIONS}
              onChange={(value) => {
                setStatusFilter(value);
                setPage(1);
              }}
              style={{ width: 112 }}
            />
            <Tag color={statusFilter === "all" ? "default" : "blue"} style={{ marginInlineEnd: 0 }}>
              共 {listData?.summary.totalCases ?? 0} 条
            </Tag>
          </Space>
        </div>

        <div className="admin-master-list">
          {listLoading ? <Spin style={{ margin: "auto", padding: 24 }} /> :
           listData?.cases.length === 0 ? <Empty style={{ margin: "auto" }} description="暂无体验跟进记录" /> :
           listData?.cases.map((item) => (
             <button
               key={item.id}
               className={`admin-master-item ${selectedId === item.id ? "active" : ""}`}
               onClick={() => setSelectedId(item.id)}
             >
               <div className="admin-master-header">
                 <span className="admin-master-title">{item.title}</span>
                 <span className="admin-master-time">{formatLocalDateTime(item.lastOccurredAt).split(" ")[1]}</span>
               </div>
               <div className="admin-master-preview">
                 {item.questionPreview || item.failureDetail || "无内容预览"}
               </div>
               <div style={{ marginTop: 6, display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                 <Tag color={recoveryStatusColor(item.status)} style={{ marginInlineEnd: 0 }}>
                   {recoveryStatusLabel(item.status)}
                 </Tag>
                 <Tag style={{ marginInlineEnd: 0 }}>{recoveryAudienceLabel(item.audience)}</Tag>
                 {item.failureCount > 1 ? <Tag style={{ marginInlineEnd: 0 }}>{recoveryOccurrenceText(item)}</Tag> : null}
               </div>
             </button>
           ))}
        </div>
        <div style={{ padding: "8px 16px", borderTop: "1px solid var(--admin-color-border)", textAlign: "center" }}>
          <Pagination simple current={page} total={listData?.page.totalItems || 0} pageSize={20} onChange={setPage} />
        </div>
      </div>

      <div className="admin-split-detail">
        {errorText ? <Alert type="error" message={errorText} showIcon style={{ margin: 16 }} /> : null}
        <ConversationRecoveryDetail
          detail={detailData}
          loading={detailLoading}
          onCaseUpdated={handleCaseUpdated}
          onError={(message) => setErrorText(message)}
        />
      </div>
    </div>
  );
}

function ConversationRecoveryDetail(props: {
  detail: AdminConversationRecoveryDetailResponse | null;
  loading: boolean;
  onCaseUpdated(nextCase: AdminConversationRecoveryCase): void;
  onError(message: string): void;
}) {
  const recoveryCase = props.detail?.case ?? null;
  const [emailOpen, setEmailOpen] = useState(false);
  const [giftOpen, setGiftOpen] = useState(false);
  const [recipientEmail, setRecipientEmail] = useState("");
  const [emailSubject, setEmailSubject] = useState("");
  const [emailBodyText, setEmailBodyText] = useState("");
  const [emailTemplateLanguage, setEmailTemplateLanguage] = useState<RecoveryEmailTemplateLanguage>("zh");
  const [resolutionSummary, setResolutionSummary] = useState("");
  const [rootCause, setRootCause] = useState("");
  const [giftPlanId, setGiftPlanId] = useState("");
  const [giftDays, setGiftDays] = useState(3);
  const [giftReason, setGiftReason] = useState("");
  const [actionLoading, setActionLoading] = useState(false);

  useEffect(() => {
    if (!recoveryCase) return;
    setEmailTemplateLanguage(resolveRecoveryEmailTemplateLanguage(recoveryCase));
    setRecipientEmail(recoveryCase.suggestedEmail.recipientEmail || "");
    setEmailSubject(recoveryCase.suggestedEmail.subject);
    setEmailBodyText(recoveryCase.suggestedEmail.bodyText);
    setResolutionSummary(recoveryCase.resolutionSummary || "");
    setRootCause(recoveryCase.rootCause || "");
    setGiftPlanId(recoveryCase.compensation.defaultPlanId || props.detail?.plans[0]?.id || "");
    setGiftDays(recoveryCase.compensationDays || 3);
    setGiftReason(`体验跟进补偿：${recoveryCase.title}`);
  }, [props.detail?.plans, recoveryCase]);

  if (props.loading && !props.detail) {
    return <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100%" }}><Spin size="large" /></div>;
  }
  if (!props.detail || !recoveryCase) {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100%", color: "var(--admin-color-subtle)" }}>
        <Empty description="选择左侧记录查看跟进详情" />
      </div>
    );
  }

  const planOptions = props.detail.plans.map((plan: AdminConversationRecoveryPlan) => ({
    value: plan.id,
    label: `${plan.name} (${plan.slug})`
  }));

  const applyEmailTemplate = (language: RecoveryEmailTemplateLanguage) => {
    const template = recoveryCase.suggestedEmail.templates?.[language] ?? recoveryCase.suggestedEmail;
    setEmailTemplateLanguage(language);
    setEmailSubject(template.subject);
    setEmailBodyText(syncRecoverySummaryIntoEmailBody(template.bodyText, "", resolutionSummary, language));
  };

  const sendEmail = async () => {
    setActionLoading(true);
    try {
      const result = await sendAdminConversationRecoveryEmail(recoveryCase.id, {
        recipientEmail,
        subject: emailSubject,
        bodyText: emailBodyText,
        templateLanguage: emailTemplateLanguage,
        rootCause,
        resolutionSummary
      });
      props.onCaseUpdated(result.case);
      setEmailOpen(false);
      Modal.success({
        title: result.mode === "debug" ? "邮件已记录为调试发送" : "跟进邮件已发送",
        content: result.mode === "debug" ? "当前 SMTP 未配置，邮件内容已写入服务日志。" : "发送结果已写入通知记录。",
        centered: true
      });
    } catch (error) {
      props.onError(error instanceof Error ? error.message : "发送跟进邮件失败");
    } finally {
      setActionLoading(false);
    }
  };

  const grantDays = async () => {
    setActionLoading(true);
    try {
      const result = await grantAdminConversationRecoveryDays(recoveryCase.id, {
        planId: giftPlanId,
        days: giftDays,
        reason: giftReason
      });
      props.onCaseUpdated(result.case);
      setGiftOpen(false);
      Modal.success({
        title: "套餐天数已赠送",
        content: `已为该客户组织赠送 ${giftDays} 天，权益变更走现有 billing 链路。`,
        centered: true
      });
    } catch (error) {
      props.onError(error instanceof Error ? error.message : "赠送套餐天数失败");
    } finally {
      setActionLoading(false);
    }
  };

  const updateStatus = (status: AdminConversationRecoveryStatus) => {
    setActionLoading(true);
    updateAdminConversationRecoveryStatus(recoveryCase.id, status)
      .then((result) => props.onCaseUpdated(result.case))
      .catch((error) => props.onError(error instanceof Error ? error.message : "更新跟进状态失败"))
      .finally(() => setActionLoading(false));
  };

  return (
    <>
      <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
        <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--admin-color-border)", background: "var(--admin-color-surface)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, marginBottom: 12 }}>
            <div>
              <h2 style={{ fontSize: 20, fontWeight: 600, margin: "0 0 4px 0" }}>{recoveryCase.title}</h2>
              <div style={{ color: "var(--admin-color-subtle)", fontSize: 13 }}>
                {displayUserLabel(recoveryCase.user)} • {formatLocalDateTime(recoveryCase.lastOccurredAt)}
              </div>
            </div>
            <Space wrap>
              <Select
                size="small"
                value={recoveryCase.status}
                options={RECOVERY_STATUS_UPDATE_OPTIONS}
                onChange={updateStatus}
                style={{ width: 104 }}
                disabled={props.loading || actionLoading}
              />
              <Tag color={recoveryStatusColor(recoveryCase.status)}>{recoveryStatusLabel(recoveryCase.status)}</Tag>
            </Space>
          </div>

          <div style={{ display: "flex", gap: 12, fontSize: 13, flexWrap: "wrap", alignItems: "center" }}>
            <Tag color="cyan">{recoverySourceLabel(recoveryCase.source)}</Tag>
            <Tag>{recoveryAudienceLabel(recoveryCase.audience)}</Tag>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--admin-color-subtle)" }}>
              <Clock3 size={14} />
              {recoveryOccurrenceText(recoveryCase)}
            </span>
            {recoveryCase.threadId ? (
              <Button size="small" type="link" href={`#admin/conversations?conversation=${encodeURIComponent(recoveryCase.threadId)}`}>
                查看会话
              </Button>
            ) : null}
          </div>
        </div>

        <div style={{ flex: 1, overflowY: "auto", padding: 24, background: "#f9fafb" }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
            <Button icon={<Mail size={14} />} type="primary" onClick={() => setEmailOpen(true)}>
              发送跟进邮件
            </Button>
            <Button
              icon={<Gift size={14} />}
              disabled={!recoveryCase.compensation.eligible || actionLoading}
              onClick={() => setGiftOpen(true)}
            >
              赠送套餐天数
            </Button>
            <Tag color={recoveryCase.compensation.eligible ? "green" : "default"} style={{ alignSelf: "center" }}>
              {recoveryCompensationReasonLabel(recoveryCase.compensation.reason)}
            </Tag>
          </div>

          <div style={{ marginBottom: 24 }}>
            <Typography.Title level={5} style={{ fontSize: 14 }}>事件现场</Typography.Title>
            <div style={{ background: "#fff", padding: 16, borderRadius: 8, border: "1px solid var(--admin-color-border)", display: "grid", gap: 10, fontSize: 13 }}>
              <div><strong>内容预览：</strong>{recoveryCase.questionPreview || "无内容预览"}</div>
              <div><strong>事件说明：</strong>{recoveryCase.failureDetail || "未记录事件摘要"}</div>
              <div><strong>组织：</strong>{recoveryCase.organization?.name || recoveryCase.organizationId || "-"}</div>
              <div><strong>邮箱：</strong>{recoveryCase.suggestedEmail.recipientEmail || "未识别，可发送前手动填写"}</div>
            </div>
          </div>

          <div style={{ marginBottom: 24 }}>
            <Typography.Title level={5} style={{ fontSize: 14 }}>跟进动作</Typography.Title>
            <div style={{ background: "#fff", padding: 16, borderRadius: 8, border: "1px solid var(--admin-color-border)", display: "grid", gap: 8, fontSize: 13 }}>
              <div>邮件通知：{recoveryCase.notifiedAt ? formatLocalDateTime(recoveryCase.notifiedAt) : "未发送"}</div>
              <div>补偿：{recoveryCase.compensationOrderId ? `${recoveryCase.compensationDays || 0} 天` : "未赠送"}</div>
              <div>根因：{recoveryCase.rootCause || "未填写"}</div>
              <div>修复说明：{recoveryCase.resolutionSummary || "未填写"}</div>
            </div>
          </div>

          <div>
            <Typography.Title level={5} style={{ fontSize: 14 }}>现场元数据</Typography.Title>
            <div style={{ background: "#282c34", color: "#abb2bf", padding: 16, borderRadius: 8, fontFamily: "monospace", whiteSpace: "pre-wrap", wordBreak: "break-all", fontSize: 12 }}>
              {formatJsonBlock(recoveryCase.metadata)}
            </div>
          </div>
        </div>
      </div>

      <Modal
        open={emailOpen}
        title="发送跟进邮件"
        okText="发送邮件"
        cancelText="取消"
        width={720}
        centered
        confirmLoading={actionLoading}
        onOk={sendEmail}
        onCancel={() => setEmailOpen(false)}
        destroyOnHidden
      >
        <div style={{ display: "grid", gap: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <Typography.Text type="secondary" style={{ fontSize: 13 }}>模板语言</Typography.Text>
            <Segmented
              value={emailTemplateLanguage}
              options={[
                { label: "中文", value: "zh" },
                { label: "English", value: "en" }
              ]}
              onChange={(value) => applyEmailTemplate(value === "en" ? "en" : "zh")}
            />
          </div>
          <label style={{ display: "grid", gap: 6 }}>
            <Typography.Text strong>收件邮箱</Typography.Text>
            <Input aria-label="收件邮箱" placeholder="user@example.com" value={recipientEmail} onChange={(event) => setRecipientEmail(event.target.value)} />
          </label>
          <label style={{ display: "grid", gap: 6 }}>
            <Typography.Text strong>邮件标题</Typography.Text>
            <Input aria-label="邮件标题" placeholder="邮件标题" value={emailSubject} onChange={(event) => setEmailSubject(event.target.value)} />
          </label>
          <label style={{ display: "grid", gap: 6 }}>
            <Typography.Text strong>内部根因（不会发送给用户）</Typography.Text>
            <Input.TextArea
              aria-label="内部根因，不会发送给用户"
              placeholder="仅供内部复盘，例如模型输出、知识库、工具调用或服务异常原因"
              rows={2}
              value={rootCause}
              onChange={(event) => setRootCause(event.target.value)}
            />
          </label>
          <label style={{ display: "grid", gap: 6 }}>
            <Typography.Text strong>用户可见说明（会进入邮件）</Typography.Text>
            <Input.TextArea
              aria-label="用户可见说明，会进入邮件"
              placeholder={RECOVERY_EMAIL_SUMMARY_PLACEHOLDER_BY_LANGUAGE[emailTemplateLanguage]}
              rows={3}
              value={resolutionSummary}
              onChange={(event) => {
                const nextValue = event.target.value;
                setEmailBodyText((current) => syncRecoverySummaryIntoEmailBody(current, resolutionSummary, nextValue, emailTemplateLanguage));
                setResolutionSummary(nextValue);
              }}
            />
          </label>
          <label style={{ display: "grid", gap: 6 }}>
            <Typography.Text strong>邮件正文</Typography.Text>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              发送时会自动套用样式化邮件模板；这里编辑的是纯文本正文和邮件客户端降级内容。
            </Typography.Text>
            <Input.TextArea
              aria-label="邮件正文"
              placeholder="邮件正文"
              rows={10}
              value={emailBodyText}
              onChange={(event) => setEmailBodyText(event.target.value)}
            />
          </label>
        </div>
      </Modal>

      <Modal
        open={giftOpen}
        title="赠送套餐天数"
        okText="确认赠送"
        cancelText="取消"
        width={560}
        centered
        confirmLoading={actionLoading}
        onOk={grantDays}
        onCancel={() => setGiftOpen(false)}
        destroyOnHidden
      >
        <div style={{ display: "grid", gap: 12 }}>
          <Select placeholder="选择套餐" value={giftPlanId || undefined} options={planOptions} onChange={setGiftPlanId} />
          <InputNumber min={1} max={90} value={giftDays} onChange={(value) => setGiftDays(Math.max(1, Number(value) || 1))} addonAfter="天" style={{ width: "100%" }} />
          <Input.TextArea rows={4} value={giftReason} onChange={(event) => setGiftReason(event.target.value)} />
          <Alert type="info" showIcon message="补偿会复用现有 billing 赠送链路，订单和订阅变更会自动留痕；赠送后再发送跟进邮件会自动包含权益补偿说明。" />
        </div>
      </Modal>
    </>
  );
}

const PRODUCT_FEEDBACK_TYPE_OPTIONS: Array<{ value: AdminProductFeedbackTypeFilter; label: string }> = [
  { value: "all", label: "全部类型" },
  { value: "usability_issue", label: "改进意见" },
  { value: "bug", label: "Bug" },
  { value: "feature_request", label: "功能建议" },
  { value: "other", label: "其他" }
];

const PRODUCT_FEEDBACK_STATUS_OPTIONS: Array<{ value: AdminProductFeedbackStatusFilter; label: string }> = [
  { value: "all", label: "全部状态" },
  { value: "open", label: "待处理" },
  { value: "triaged", label: "已分诊" },
  { value: "in_progress", label: "处理中" },
  { value: "resolved", label: "已解决" },
  { value: "closed", label: "已关闭" }
];

const PRODUCT_FEEDBACK_STATUS_UPDATE_OPTIONS: Array<{ value: AdminProductFeedbackStatus; label: string }> = PRODUCT_FEEDBACK_STATUS_OPTIONS
  .filter((item): item is { value: AdminProductFeedbackStatus; label: string } => item.value !== "all");

const PRODUCT_FEEDBACK_SORT_OPTIONS: Array<{ value: AdminProductFeedbackSort; label: string }> = [
  { value: "created_desc", label: "最近提交" },
  { value: "updated_desc", label: "最近处理" }
];

function ProductFeedbackWorkspace() {
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<AdminProductFeedbackTypeFilter>("all");
  const [statusFilter, setStatusFilter] = useState<AdminProductFeedbackStatusFilter>("all");
  const [sort, setSort] = useState<AdminProductFeedbackSort>("created_desc");
  const [page, setPage] = useState(1);

  const [listLoading, setListLoading] = useState(true);
  const [listData, setListData] = useState<AdminProductFeedbackListResponse | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [detailData, setDetailData] = useState<AdminProductFeedbackDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [errorText, setErrorText] = useState("");

  const deferredQuery = useDeferredValue(query.trim());

  useEffect(() => {
    let active = true;
    setListLoading(true);
    setErrorText("");
    fetchAdminProductFeedbackList({
      query: deferredQuery || undefined,
      type: typeFilter,
      status: statusFilter,
      sort,
      page,
      pageSize: 20
    })
      .then((res) => {
        if (!active) return;
        setListData(res);
        if (!selectedId && res.feedback[0]?.id) {
          setSelectedId(res.feedback[0].id);
        }
      })
      .catch((error) => {
        if (active) setErrorText(error instanceof Error ? error.message : "加载系统反馈失败");
      })
      .finally(() => active && setListLoading(false));
    return () => { active = false; };
  }, [deferredQuery, page, selectedId, sort, statusFilter, typeFilter]);

  useEffect(() => {
    if (!selectedId) {
      setDetailData(null);
      return;
    }
    let active = true;
    setDetailLoading(true);
    setErrorText("");
    fetchAdminProductFeedbackDetail(selectedId)
      .then((res) => active && setDetailData(res))
      .catch((error) => {
        if (active) {
          setErrorText(error instanceof Error ? error.message : "加载系统反馈详情失败");
          setDetailData(null);
        }
      })
      .finally(() => active && setDetailLoading(false));
    return () => { active = false; };
  }, [selectedId]);

  return (
    <div className="admin-split-layout">
      <div className="admin-split-master">
        <div style={{ padding: '16px', borderBottom: '1px solid var(--admin-color-border)' }}>
          <Input
            prefix={<Search size={14} />}
            placeholder="搜索反馈内容、用户或上下文..."
            value={query}
            onChange={e => {
              setQuery(e.target.value);
              setPage(1);
            }}
            style={{ marginBottom: 12 }}
          />
          <Space style={{ width: '100%', justifyContent: 'space-between' }}>
            <Select
              size="small"
              value={typeFilter}
              options={PRODUCT_FEEDBACK_TYPE_OPTIONS}
              onChange={(value) => {
                setTypeFilter(value);
                setPage(1);
              }}
              style={{ width: 96 }}
            />
            <Select
              size="small"
              value={statusFilter}
              options={PRODUCT_FEEDBACK_STATUS_OPTIONS}
              onChange={(value) => {
                setStatusFilter(value);
                setPage(1);
              }}
              style={{ width: 96 }}
            />
            <Select size="small" value={sort} options={PRODUCT_FEEDBACK_SORT_OPTIONS} onChange={setSort} style={{ width: 96 }} />
          </Space>
        </div>

        <div className="admin-master-list">
          {listLoading ? <Spin style={{ margin: 'auto', padding: 24 }} /> :
           listData?.feedback.length === 0 ? <Empty style={{ margin: 'auto' }} /> :
           listData?.feedback.map(item => (
             <button
               key={item.id}
               className={`admin-master-item ${selectedId === item.id ? 'active' : ''}`}
               onClick={() => setSelectedId(item.id)}
             >
               <div className="admin-master-header">
                 <span className="admin-master-title">{productFeedbackTypeLabel(item.type)}</span>
                 <span className="admin-master-time">{formatLocalDateTime(item.createdAt).split(' ')[1]}</span>
               </div>
               <div className="admin-master-preview">
                 {item.description || "无反馈内容"}
               </div>
               <div style={{ marginTop: 6, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                 <Tag color={productFeedbackStatusColor(item.status)} style={{ marginInlineEnd: 0 }}>
                   {productFeedbackStatusLabel(item.status)}
                 </Tag>
                 {item.severity ? <Tag style={{ marginInlineEnd: 0 }}>影响: {productFeedbackSeverityLabel(item.severity)}</Tag> : null}
                 <span style={{ fontSize: 11, opacity: selectedId === item.id ? 0.8 : 0.5 }}>{displayUserLabel(item.user)}</span>
               </div>
             </button>
           ))}
        </div>
        <div style={{ padding: '8px 16px', borderTop: '1px solid var(--admin-color-border)', textAlign: 'center' }}>
          <Pagination simple current={page} total={listData?.page.totalItems || 0} pageSize={20} onChange={setPage} />
        </div>
      </div>

      <div className="admin-split-detail">
        {errorText ? <Alert type="error" message={errorText} showIcon style={{ margin: 16 }} /> : null}
        <ProductFeedbackDetail
          detail={detailData}
          loading={detailLoading}
          onStatusChange={(nextStatus) => {
            if (!detailData?.feedback) return;
            const feedbackId = detailData.feedback.id;
            setDetailLoading(true);
            updateAdminProductFeedbackStatus(feedbackId, nextStatus)
              .then((next) => {
                setDetailData((previous) => ({ ...next, reply: previous?.reply }));
                setListData((prev) => prev
                  ? {
                      ...prev,
                      feedback: prev.feedback.map((item) => item.id === feedbackId ? next.feedback : item)
                    }
                  : prev
                );
              })
              .catch((error) => setErrorText(error instanceof Error ? error.message : "更新系统反馈失败"))
              .finally(() => setDetailLoading(false));
          }}
          onReplyResolved={(result) => {
            setDetailData({ feedback: result.feedback, reply: result.reply });
            setListData((prev) => prev
              ? {
                  ...prev,
                  feedback: prev.feedback.map((item) => item.id === result.feedback.id ? result.feedback : item)
                }
              : prev
            );
          }}
        />
      </div>
    </div>
  );
}

export function ProductFeedbackDetail(props: {
  detail: AdminProductFeedbackDetailResponse | null;
  loading: boolean;
  onStatusChange(status: AdminProductFeedbackStatus): void;
  onReplyResolved(result: AdminProductFeedbackReplyResult): void;
}) {
  const [previewImage, setPreviewImage] = useState<ProductFeedbackImageAttachment | null>(null);
  const [replyOpen, setReplyOpen] = useState(false);

  useEffect(() => {
    setPreviewImage(null);
    setReplyOpen(false);
  }, [props.detail?.feedback.id]);

  if (props.loading && !props.detail) {
    return <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}><Spin size="large" /></div>;
  }
  if (!props.detail) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'var(--admin-color-subtle)' }}>
        <Empty description="选择左侧反馈查看详情" />
      </div>
    );
  }

  const { feedback } = props.detail;
  const imageAttachments = productFeedbackImagesFromContext(feedback.context);

  return (
    <>
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ padding: '20px 24px', borderBottom: '1px solid var(--admin-color-border)', background: 'var(--admin-color-surface)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, marginBottom: 12 }}>
          <div>
            <h2 style={{ fontSize: 20, fontWeight: 600, margin: '0 0 4px 0' }}>
              {productFeedbackTypeLabel(feedback.type)}
            </h2>
            <div style={{ color: 'var(--admin-color-subtle)', fontSize: 13 }}>
              {displayUserLabel(feedback.user)} • {formatLocalDateTime(feedback.createdAt)}
            </div>
          </div>
          <Space wrap>
            {props.detail.reply ? (
              <Button
                type="primary"
                size="small"
                icon={<Mail size={14} />}
                onClick={() => setReplyOpen(true)}
                disabled={props.loading || !props.detail.reply.draft.recipientEmail}
              >
                {props.detail.reply.history.some((item) => item.status === "sent") ? "再次回复" : "回复并解决"}
              </Button>
            ) : null}
            <Select
              size="small"
              value={feedback.status}
              options={PRODUCT_FEEDBACK_STATUS_UPDATE_OPTIONS}
              onChange={props.onStatusChange}
              style={{ width: 104 }}
              disabled={props.loading}
            />
            <Tag color={productFeedbackStatusColor(feedback.status)}>{productFeedbackStatusLabel(feedback.status)}</Tag>
          </Space>
        </div>

        <div style={{ display: 'flex', gap: 24, fontSize: 13, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--admin-color-subtle)' }}>
            <MessageSquareText size={14} />
            <span>类型: {productFeedbackTypeLabel(feedback.type)}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--admin-color-subtle)' }}>
            <Activity size={14} />
            <span>影响: {productFeedbackSeverityLabel(feedback.severity)}</span>
          </div>
          {feedback.threadId ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--admin-color-subtle)' }}>
              <HardDrive size={14} />
              <span>关联会话: {feedback.threadId.slice(0, 8)}</span>
              <Button size="small" type="link" href={`#admin/conversations?conversation=${encodeURIComponent(feedback.threadId)}`}>
                查看会话
              </Button>
            </div>
          ) : null}
        </div>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '24px', background: '#f9fafb' }}>
        {feedback.status === "resolved" && props.detail.reply?.history.some((item) => item.status === "sent") ? (
          <Alert
            type="success"
            showIcon
            message="已向反馈人发送处理结果，反馈状态已更新为已解决。"
            style={{ marginBottom: 20 }}
          />
        ) : null}
        <div style={{ marginBottom: 24 }}>
          <Typography.Title level={5} style={{ fontSize: 14 }}>反馈内容</Typography.Title>
          <div style={{ background: '#fff', padding: 16, borderRadius: 8, whiteSpace: 'pre-wrap', wordBreak: 'break-word', border: '1px solid var(--admin-color-border)', fontSize: 14 }}>
            {feedback.description}
          </div>
        </div>

        {props.detail.reply ? (
          <div style={{ marginBottom: 24 }}>
            <Typography.Title level={5} style={{ fontSize: 14 }}>回复记录</Typography.Title>
            {props.detail.reply.history.length > 0 ? (
              <div style={{ display: "grid", gap: 10 }}>
                {props.detail.reply.history.map((reply) => (
                  <div
                    key={reply.id}
                    style={{ background: "#fff", padding: 14, borderRadius: 8, border: "1px solid var(--admin-color-border)", display: "grid", gap: 8 }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                        <Mail size={14} />
                        <Typography.Text strong ellipsis>{reply.subject || "反馈处理结果"}</Typography.Text>
                      </div>
                      <Tag color={reply.status === "sent" ? "success" : reply.status === "failed" ? "error" : "processing"} style={{ marginInlineEnd: 0 }}>
                        {reply.status === "sent" ? "已发送" : reply.status === "failed" ? "发送失败" : "发送中"}
                      </Tag>
                    </div>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {reply.recipientEmail || "未记录收件人"} · {formatLocalDateTime(reply.updatedAt)} · {reply.templateLanguage === "en" ? "English" : "中文"}
                      {reply.imageCount > 0 ? ` · ${reply.imageCount} 张内嵌图片` : ""}
                    </Typography.Text>
                    {reply.bodyText ? (
                      <div style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", fontSize: 13, lineHeight: 1.6, color: "#4b5563" }}>
                        {reply.bodyText}
                      </div>
                    ) : null}
                    {reply.errorMessage ? <Alert type="error" showIcon message={reply.errorMessage} /> : null}
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ background: "#fff", padding: 16, borderRadius: 8, border: "1px dashed var(--admin-color-border)", color: "var(--admin-color-subtle)", fontSize: 13 }}>
                尚未回复反馈人。发送成功后，邮件主题、正文、语言和图片数量会记录在这里。
              </div>
            )}
          </div>
        ) : null}

        {imageAttachments.length > 0 ? (
          <div style={{ marginBottom: 24 }}>
            <Typography.Title level={5} style={{ fontSize: 14 }}>图片附件</Typography.Title>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
              {imageAttachments.map((image) => (
                <button
                  type="button"
                  key={image.id}
                  onClick={() => setPreviewImage(image)}
                  style={{ display: 'block', overflow: 'hidden', padding: 0, borderRadius: 8, border: '1px solid var(--admin-color-border)', background: '#fff', color: 'inherit', textDecoration: 'none', textAlign: 'left', cursor: 'zoom-in' }}
                  aria-label={`放大查看 ${image.name}`}
                >
                  <img
                    src={image.dataUrl}
                    alt={image.name}
                    style={{ display: 'block', width: '100%', aspectRatio: '16 / 10', objectFit: 'cover', background: '#f1f5f9' }}
                  />
                  <div style={{ display: 'grid', gap: 2, padding: '8px 10px' }}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12, fontWeight: 600 }}>
                      {image.name}
                    </span>
                    <span style={{ color: 'var(--admin-color-subtle)', fontSize: 11 }}>
                      {image.mimeType} · {formatBytes(image.size)}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div style={{ marginBottom: 24 }}>
          <Typography.Title level={5} style={{ fontSize: 14 }}>提交信息</Typography.Title>
          <div style={{ background: '#fff', padding: 16, borderRadius: 8, border: '1px solid var(--admin-color-border)', display: 'grid', gap: 8, fontSize: 13 }}>
            <div>提交人: {displayUserLabel(feedback.user)}</div>
            <div>创建时间: {formatLocalDateTime(feedback.createdAt)}</div>
            <div>更新时间: {formatLocalDateTime(feedback.updatedAt)}</div>
          </div>
        </div>

        <div>
          <Typography.Title level={5} style={{ fontSize: 14 }}>现场上下文</Typography.Title>
          <div style={{ background: '#282c34', color: '#abb2bf', padding: 16, borderRadius: 8, fontFamily: 'monospace', whiteSpace: 'pre-wrap', wordBreak: 'break-all', fontSize: 12 }}>
            {formatJsonBlock(feedback.context)}
          </div>
        </div>
      </div>
    </div>
    <Modal
      open={Boolean(previewImage)}
      title={previewImage?.name || "图片预览"}
      footer={null}
      centered
      width={960}
      onCancel={() => setPreviewImage(null)}
      destroyOnHidden
    >
      {previewImage ? (
        <img
          src={previewImage.dataUrl}
          alt={previewImage.name}
          style={{ display: 'block', width: '100%', maxHeight: '72vh', objectFit: 'contain', borderRadius: 8, background: '#f8fafc' }}
        />
      ) : null}
    </Modal>
    {props.detail.reply ? (
      <ProductFeedbackReplyModal
        open={replyOpen}
        detail={props.detail}
        sourceImages={imageAttachments}
        onClose={() => setReplyOpen(false)}
        onResolved={props.onReplyResolved}
      />
    ) : null}
    </>
  );
}

export function ConversationAuditView() {
  const [mode, setMode] = useState<AuditMode>(() => readConversationAuditHashState().mode);
  useEffect(() => {
    const sync = () => setMode(readConversationAuditHashState().mode);
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div className="admin-page-container" style={{ paddingBottom: 0, paddingTop: 0, gap: 0, flex: 'none', marginBottom: 12 }}>
        <Tabs 
          activeKey={mode} 
          onChange={k => { setMode(k as AuditMode); window.history.replaceState(null, "", `#admin/conversations?mode=${k}`); }}
          items={[
            { key: "conversations", label: "用户交互会话" },
            { key: "send_failures", label: "发送失败" },
            { key: "portal_presence", label: "Portal 访问" },
            { key: "customer_recovery", label: "体验跟进" },
            { key: "ai_reviews", label: "Zendesk AI评分" },
            { key: "product_feedback", label: "系统反馈" },
            { key: "api", label: "底层 API 调用" }
          ]}
          style={{ marginBottom: -12 }}
        />
      </div>
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        {mode === "send_failures" ? (
          <SendFailureAuditView />
        ) : mode === "portal_presence" ? (
          <PortalPresenceAuditView />
        ) : mode === "conversations" ? (
          <ConversationWorkspace />
        ) : mode === "customer_recovery" ? (
          <ConversationRecoveryWorkspace />
        ) : mode === "ai_reviews" ? (
          <AiReviewWorkspace />
        ) : mode === "product_feedback" ? (
          <ProductFeedbackWorkspace />
        ) : (
          <ApiAuditWorkspace />
        )}
      </div>
    </div>
  );
}

export default ConversationAuditView;
