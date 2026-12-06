import { useEffect, useState } from "react";
import { Alert, Button, Tabs, Typography, Tag, Space, Spin, Switch } from "antd";
import { Settings2, HardDrive, LayoutDashboard, ShieldCheck, Users, Box, History, Save, Send, FileCheck2, Gauge, ScanSearch, BellRing } from "lucide-react";

import { useBranding } from "../branding/BrandingProvider";
import { fetchSystemSettings, publishSystemSettings, saveSystemSettingsDraft, uploadSystemSettingsBrandingAsset, type BrandingAssetKind } from "./api";
import { ArtifactAccessSettingsView } from "./ArtifactAccessSettingsView";
import { BrandingSettingsView } from "./BrandingSettingsView";
import { ModelDefaultsView } from "./ModelDefaultsView";
import { OrganizationDefaultsView } from "./OrganizationDefaultsView";
import { PublishHistoryView } from "./PublishHistoryView";
import { RetentionUploadView } from "./RetentionUploadView";
import { SafetySettingsView } from "./SafetySettingsView";
import { ConversationSecurityReviewSettingsView } from "./ConversationSecurityReviewSettingsView";
import { UsageGovernanceSettingsView } from "./UsageGovernanceSettingsView";
import { AdminEmailNotificationSettingsView } from "./AdminEmailNotificationSettingsView";
import { LocalBridgeVisibilitySettingsView } from "./LocalBridgeVisibilitySettingsView";
import { LIVE_CARDS_NAME, LiveCardsSettingsView } from "./LiveCardsSettingsView";
import type {
  SystemSettingsFieldErrors,
  SystemSettingsPayload,
  SystemSettingsSection,
  SystemSettingsVersionMeta,
  SystemSettingsVersionRecord
} from "./types";
import { firstSectionWithFieldErrors, parseSystemSettingsValidationDetail } from "./validation";
import { formatAdminDateTime } from "../../lib/formatters";

const SECTIONS: Array<{ id: SystemSettingsSection; label: string; icon: any; group: string }> = [
  { id: "branding", label: "基本设置", icon: Settings2, group: '常规' },
  { id: "local-bridge", label: "本机文件夹", icon: HardDrive, group: '常规' },
  { id: "live-cards", label: LIVE_CARDS_NAME, icon: LayoutDashboard, group: '常规' },
  { id: "model-defaults", label: "运行时默认与兜底", icon: Box, group: '常规' },
  { id: "organization-defaults", label: "组织默认值", icon: Users, group: '常规' },
  { id: "retention-upload", label: "保留与上传", icon: HardDrive, group: '安全与数据' },
  { id: "artifact-access", label: "外部文件访问", icon: FileCheck2, group: '安全与数据' },
  { id: "safety", label: "安全策略", icon: ShieldCheck, group: '安全与数据' },
  { id: "conversation-security-review", label: "对话安全审查", icon: ScanSearch, group: '安全与数据' },
  { id: "usage-governance", label: "用量治理", icon: Gauge, group: '运营' },
  { id: "admin-email-notifications", label: "通知策略", icon: BellRing, group: '运营' },
  { id: "publish-history", label: "发布记录", icon: History, group: '系统' }
];

function clonePayload(payload: SystemSettingsPayload): SystemSettingsPayload {
  return {
    localBridgeVisibility: { ...payload.localBridgeVisibility, emails: [...payload.localBridgeVisibility.emails] },
    liveCards: { ...payload.liveCards, emails: [...payload.liveCards.emails] },
    branding: { ...payload.branding },
    platformDefaults: { ...payload.platformDefaults },
    retention: { ...payload.retention },
    uploads: { ...payload.uploads },
    artifactAccess: {
      ...payload.artifactAccess,
      allowedExtensions: [...payload.artifactAccess.allowedExtensions],
      rules: payload.artifactAccess.rules.map((rule) => ({
        ...rule,
        allowedExtensions: rule.allowedExtensions ? [...rule.allowedExtensions] : undefined
      }))
    },
    safety: { ...payload.safety },
    conversationSecurityReview: {
      ...payload.conversationSecurityReview,
      audiences: { ...payload.conversationSecurityReview.audiences },
      channels: { ...payload.conversationSecurityReview.channels },
      agentModeIds: [...payload.conversationSecurityReview.agentModeIds],
      knowledgeSetIds: [...payload.conversationSecurityReview.knowledgeSetIds],
      context: { ...payload.conversationSecurityReview.context },
      thresholds: { ...payload.conversationSecurityReview.thresholds },
      repeatedRisk: { ...payload.conversationSecurityReview.repeatedRisk },
      notification: {
        ...payload.conversationSecurityReview.notification,
        recipientUserIds: [...payload.conversationSecurityReview.notification.recipientUserIds]
      }
    },
    organizationDefaults: { ...payload.organizationDefaults },
    codexMemory: { ...payload.codexMemory },
    enterpriseContext: {
      ...payload.enterpriseContext,
      channels: { ...payload.enterpriseContext.channels },
      fields: { ...payload.enterpriseContext.fields },
      agentOverrides: payload.enterpriseContext.agentOverrides.map((item) => ({ ...item }))
    },
    pythonRuntime: { ...payload.pythonRuntime },
    adminEmailNotifications: {
      ...payload.adminEmailNotifications,
      recipientEmails: [...payload.adminEmailNotifications.recipientEmails],
      events: Object.fromEntries(
        Object.entries(payload.adminEmailNotifications.events).map(([key, event]) => [key, { ...event }])
      ) as SystemSettingsPayload["adminEmailNotifications"]["events"]
    },
    behavior: {
      ...payload.behavior,
      portalWelcomeSuggestions: payload.behavior.portalWelcomeSuggestions.map((item) => ({ ...item })),
      answerFeedback: { ...payload.behavior.answerFeedback }
    }
  };
}

function cloneRecord(record: SystemSettingsVersionRecord): SystemSettingsVersionRecord {
  return { ...record, payload: clonePayload(record.payload) };
}

function formatVersionLabel(meta: SystemSettingsVersionMeta | null) {
  if (!meta) return "尚未发布";
  return `v${meta.versionNumber}`;
}

function fieldPaths(prefix: string, patch: Record<string, unknown>) {
  return Object.keys(patch).map((key) => `${prefix}.${key}`);
}

function getValidationMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  return "请求失败";
}

function formatLocalDateTime(value?: string | null) {
  if (!value) return "未记录";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "未记录";
  return formatAdminDateTime(parsed);
}

function isPayloadSectionChanged(left: unknown, right: unknown) {
  if (right == null) return true;
  return JSON.stringify(left) !== JSON.stringify(right);
}

function applySystemSettingsResponse(
  response: {
    draft: SystemSettingsVersionRecord;
    published: SystemSettingsVersionRecord | null;
    draftMeta: SystemSettingsVersionMeta;
    publishedMeta: SystemSettingsVersionMeta | null;
  },
  setters: {
    setDraftRecord(next: SystemSettingsVersionRecord): void;
    setPublishedRecord(next: SystemSettingsVersionRecord | null): void;
    setDraftMeta(next: SystemSettingsVersionMeta): void;
    setPublishedMeta(next: SystemSettingsVersionMeta | null): void;
  }
) {
  setters.setDraftRecord(cloneRecord(response.draft));
  setters.setPublishedRecord(response.published ? cloneRecord(response.published) : null);
  setters.setDraftMeta(response.draftMeta);
  setters.setPublishedMeta(response.publishedMeta);
}

export function SystemSettingsShell() {
  const { reload: reloadRuntimeConfig } = useBranding();
  const [section, setSection] = useState<SystemSettingsSection>("branding");
  const [draftRecord, setDraftRecord] = useState<SystemSettingsVersionRecord | null>(null);
  const [publishedRecord, setPublishedRecord] = useState<SystemSettingsVersionRecord | null>(null);
  const [draftMeta, setDraftMeta] = useState<SystemSettingsVersionMeta | null>(null);
  const [publishedMeta, setPublishedMeta] = useState<SystemSettingsVersionMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadErrorText, setLoadErrorText] = useState("");
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [errorText, setErrorText] = useState("");
  const [successText, setSuccessText] = useState("");
  const [fieldErrors, setFieldErrors] = useState<SystemSettingsFieldErrors>({});

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const response = await fetchSystemSettings();
        if (!active) return;
        setDraftRecord(cloneRecord(response.draft));
        setPublishedRecord(response.published ? cloneRecord(response.published) : null);
        setDraftMeta(response.draftMeta);
        setPublishedMeta(response.publishedMeta);
      } catch (error) {
        if (active) setLoadErrorText(getValidationMessage(error));
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, []);

  async function reloadSettings() {
    setLoading(true);
    setLoadErrorText("");
    setErrorText("");
    setSuccessText("");
    setFieldErrors({});
    try {
      const response = await fetchSystemSettings();
      setDraftRecord(cloneRecord(response.draft));
      setPublishedRecord(response.published ? cloneRecord(response.published) : null);
      setDraftMeta(response.draftMeta);
      setPublishedMeta(response.publishedMeta);
    } catch (error) {
      setLoadErrorText(getValidationMessage(error));
    } finally {
      setLoading(false);
    }
  }

  function updateDraft(
    updater: (current: SystemSettingsVersionRecord) => SystemSettingsVersionRecord,
    pathsToClear: string[]
  ) {
    setDraftRecord((current) => (current ? updater(current) : current));
    setErrorText("");
    setFieldErrors((current) => {
      if (pathsToClear.length === 0) return current;
      const next = { ...current };
      for (const path of pathsToClear) {
        delete next[path];
        for (const key of Object.keys(next)) {
          if (key.startsWith(`${path}.`)) {
            delete next[key];
          }
        }
      }
      return next;
    });
  }

  function updateDraftBranding(patch: Partial<SystemSettingsPayload["branding"]>) {
    updateDraft(c => ({ ...c, payload: { ...c.payload, branding: { ...c.payload.branding, ...patch } } }), fieldPaths("branding", patch));
  }

  function updateDraftPlatformDefaults(patch: Partial<SystemSettingsPayload["platformDefaults"]>) {
    updateDraft(c => ({ ...c, payload: { ...c.payload, platformDefaults: { ...c.payload.platformDefaults, ...patch } } }), fieldPaths("platformDefaults", patch));
  }

  function updateDraftRetention(patch: Partial<SystemSettingsPayload["retention"]>) {
    updateDraft(c => ({ ...c, payload: { ...c.payload, retention: { ...c.payload.retention, ...patch } } }), fieldPaths("retention", patch));
  }

  function updateDraftUploads(patch: Partial<SystemSettingsPayload["uploads"]>) {
    updateDraft(c => ({ ...c, payload: { ...c.payload, uploads: { ...c.payload.uploads, ...patch } } }), fieldPaths("uploads", patch));
  }

  function updateDraftArtifactAccess(patch: Partial<SystemSettingsPayload["artifactAccess"]>) {
    updateDraft(c => ({ ...c, payload: { ...c.payload, artifactAccess: { ...c.payload.artifactAccess, ...patch } } }), fieldPaths("artifactAccess", patch));
  }

  function updateDraftSafety(patch: Partial<SystemSettingsPayload["safety"]>) {
    updateDraft(c => ({ ...c, payload: { ...c.payload, safety: { ...c.payload.safety, ...patch } } }), fieldPaths("safety", patch));
  }

  function updateDraftConversationSecurityReview(
    patch: Partial<SystemSettingsPayload["conversationSecurityReview"]>
  ) {
    updateDraft(
      c => ({
        ...c,
        payload: {
          ...c.payload,
          conversationSecurityReview: {
            ...c.payload.conversationSecurityReview,
            ...patch
          }
        }
      }),
      fieldPaths("conversationSecurityReview", patch)
    );
  }

  function updateDraftOrganization(patch: Partial<SystemSettingsPayload["organizationDefaults"]>) {
    updateDraft(c => ({ ...c, payload: { ...c.payload, organizationDefaults: { ...c.payload.organizationDefaults, ...patch } } }), fieldPaths("organizationDefaults", patch));
  }

  function updateDraftAdminEmailNotifications(patch: Partial<SystemSettingsPayload["adminEmailNotifications"]>) {
    updateDraft(
      c => ({
        ...c,
        payload: {
          ...c.payload,
          adminEmailNotifications: { ...c.payload.adminEmailNotifications, ...patch }
        }
      }),
      fieldPaths("adminEmailNotifications", patch)
    );
  }

  function updateDraftBehavior(patch: Partial<SystemSettingsPayload["behavior"]>) {
    updateDraft(c => ({ ...c, payload: { ...c.payload, behavior: { ...c.payload.behavior, ...patch } } }), fieldPaths("behavior", patch));
  }

  async function uploadBrandingAsset(kind: BrandingAssetKind, file: File): Promise<string> {
    const asset = await uploadSystemSettingsBrandingAsset(kind, file);
    return asset.url;
  }

  async function persistDraft(options?: { successText?: string }) {
    if (!draftRecord || loading || saving || publishing) return false;
    setSaving(true);
    setErrorText("");
    setSuccessText("");
    try {
      const response = await saveSystemSettingsDraft(draftRecord.payload);
      applySystemSettingsResponse(response, { setDraftRecord, setPublishedRecord, setDraftMeta, setPublishedMeta });
      setFieldErrors({});
      if (options?.successText) setSuccessText(options.successText);
      return true;
    } catch (error) {
      const message = getValidationMessage(error);
      const parsed = parseSystemSettingsValidationDetail(message);
      if (Object.keys(parsed.fieldErrors).length > 0) {
        setFieldErrors(parsed.fieldErrors);
        const nextSection = firstSectionWithFieldErrors(parsed.fieldErrors);
        if (nextSection) setSection(nextSection);
        setErrorText(parsed.summary);
      } else {
        setErrorText(message);
      }
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveDraft() {
    await persistDraft({ successText: "草稿已保存" });
  }

  async function handlePublish() {
    if (!draftRecord || loading || saving || publishing) return;
    setPublishing(true);
    setErrorText("");
    setSuccessText("");
    try {
      const saved = await persistDraft();
      if (!saved) return;
      const response = await publishSystemSettings();
      applySystemSettingsResponse(response, { setDraftRecord, setPublishedRecord, setDraftMeta, setPublishedMeta });
      await reloadRuntimeConfig();
      setFieldErrors({});
      setSuccessText("设置已发布");
    } catch (error) {
      const message = getValidationMessage(error);
      const parsed = parseSystemSettingsValidationDetail(message);
      if (Object.keys(parsed.fieldErrors).length > 0) {
        setFieldErrors(parsed.fieldErrors);
        const nextSection = firstSectionWithFieldErrors(parsed.fieldErrors);
        if (nextSection) setSection(nextSection);
        setErrorText(parsed.summary);
      } else {
        setErrorText(message);
      }
    } finally {
      setPublishing(false);
    }
  }

  if (loading && !draftRecord && !loadErrorText) {
    return <div style={{ display: 'flex', justifyContent: 'center', padding: 64 }}><Spin size="large" /></div>;
  }

  if (loadErrorText && !draftRecord) {
    return (
      <div className="admin-card">
        <Typography.Title level={4}>系统配置</Typography.Title>
        <Alert type="error" message="加载失败" description={loadErrorText} showIcon style={{ marginBottom: 16 }} />
        <Button onClick={() => void reloadSettings()}>重试加载</Button>
      </div>
    );
  }

  if (!draftRecord || !draftMeta) return null;

  const draftPayload = draftRecord.payload;
  const publishedPayload = publishedRecord?.payload ?? null;
  const changedAreaCount = [
    isPayloadSectionChanged(draftPayload.localBridgeVisibility, publishedPayload?.localBridgeVisibility),
    isPayloadSectionChanged(draftPayload.liveCards, publishedPayload?.liveCards),
    isPayloadSectionChanged(draftPayload.branding, publishedPayload?.branding),
    isPayloadSectionChanged(draftPayload.platformDefaults, publishedPayload?.platformDefaults),
    isPayloadSectionChanged({ retention: draftPayload.retention, uploads: draftPayload.uploads }, publishedPayload ? { retention: publishedPayload.retention, uploads: publishedPayload.uploads } : null),
    isPayloadSectionChanged(draftPayload.artifactAccess, publishedPayload?.artifactAccess),
    isPayloadSectionChanged(draftPayload.safety, publishedPayload?.safety),
    isPayloadSectionChanged(
      draftPayload.conversationSecurityReview,
      publishedPayload?.conversationSecurityReview
    ),
    isPayloadSectionChanged(draftPayload.organizationDefaults, publishedPayload?.organizationDefaults),
    isPayloadSectionChanged(draftPayload.adminEmailNotifications, publishedPayload?.adminEmailNotifications),
    isPayloadSectionChanged(draftPayload.behavior, publishedPayload?.behavior)
  ].filter(Boolean).length;

  const currentSectionItem = SECTIONS.find((item) => item.id === section);
  const isDraftBackedSection = section !== "usage-governance";
  
  // Group SECTIONS
  const groups = Array.from(new Set(SECTIONS.map(s => s.group)));

  return (
    <div className="admin-settings-layout">
      {/* Sidebar Navigation (macOS System Settings Style) */}
      <div className="admin-settings-sidebar">
        {groups.map(group => (
          <div key={group} className="admin-settings-nav-group">
            <div className="admin-settings-nav-group-title">{group}</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {SECTIONS.filter(s => s.group === group).map(item => {
                const Icon = item.icon;
                const isActive = section === item.id;
                return (
                  <button
                    key={item.id}
                    className={`admin-settings-nav-item ${isActive ? 'active' : ''}`}
                    onClick={() => setSection(item.id)}
                  >
                    <div className="admin-settings-nav-icon">
                      <Icon size={16} />
                    </div>
                    <span style={{ fontWeight: isActive ? 500 : 400 }}>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Main Content Area */}
      <div
        className={`admin-settings-content ${
          section === "conversation-security-review" ? "conversation-security-review-active" : section === "local-bridge" || section === "live-cards" ? "local-bridge-visibility-active" : ""
        }`}
      >
        <div className="admin-settings-content-header">
          <div>
            <div className="admin-settings-page-title-line">
              <Typography.Title level={4} style={{ margin: '0 0 4px 0', fontSize: 20 }}>
                {currentSectionItem?.label}
              </Typography.Title>
              {section === "conversation-security-review" ? (
                <Tag color={draftPayload.conversationSecurityReview.observationMode ? "gold" : "blue"}>
                  {draftPayload.conversationSecurityReview.observationMode ? "观察模式" : "告警生效"}
                </Tag>
              ) : null}
            </div>
            {isDraftBackedSection ? (
              <Space size={16}>
                <span style={{ fontSize: 13, color: 'var(--admin-color-subtle)' }}>草稿 {formatVersionLabel(draftMeta)}</span>
                {publishedMeta && <span style={{ fontSize: 13, color: 'var(--admin-color-subtle)' }}>发布 {formatVersionLabel(publishedMeta)}</span>}
              </Space>
            ) : (
              <span style={{ fontSize: 13, color: 'var(--admin-color-subtle)' }}>即时生效配置，不进入草稿发布流</span>
            )}
          </div>
          <div className="admin-settings-header-actions">
            {isDraftBackedSection && changedAreaCount > 0 && (
              <Tag color="processing" style={{ borderRadius: 12 }}>
                有 {changedAreaCount} 项未发布变更
              </Tag>
            )}
            {section === "conversation-security-review" ? (
              <label className="conversation-security-review-master">
                <span>启用对话安全审查</span>
                <Switch
                  checked={draftPayload.conversationSecurityReview.enabled}
                  disabled={saving || publishing}
                  onChange={(enabled) => updateDraftConversationSecurityReview({ enabled })}
                />
              </label>
            ) : null}
          </div>
        </div>

        <div className="admin-settings-content-scroll">
          {errorText && <Alert type="error" showIcon message={errorText} style={{ marginBottom: 24 }} closable onClose={() => setErrorText("")} />}
          {successText && <Alert type="success" showIcon message={successText} style={{ marginBottom: 24 }} closable onClose={() => setSuccessText("")} />}

          {section === "branding" && (
            <BrandingSettingsView
              value={draftPayload.branding}
              behavior={draftPayload.behavior}
              fieldErrors={fieldErrors}
              disabled={saving || publishing}
              onChange={updateDraftBranding}
              onBehaviorChange={updateDraftBehavior}
              onAssetUpload={uploadBrandingAsset}
            />
          )}
          {section === "model-defaults" && (
            <ModelDefaultsView value={draftPayload.platformDefaults} fieldErrors={fieldErrors} disabled={saving || publishing} onChange={updateDraftPlatformDefaults} />
          )}
          {section === "retention-upload" && (
            <RetentionUploadView retention={draftPayload.retention} uploads={draftPayload.uploads} fieldErrors={fieldErrors} disabled={saving || publishing} onRetentionChange={updateDraftRetention} onUploadsChange={updateDraftUploads} />
          )}
          {section === "artifact-access" && (
            <ArtifactAccessSettingsView value={draftPayload.artifactAccess} fieldErrors={fieldErrors} disabled={saving || publishing} onChange={updateDraftArtifactAccess} />
          )}
          {section === "safety" && (
            <SafetySettingsView value={draftPayload.safety} disabled={saving || publishing} onChange={updateDraftSafety} />
          )}
          {section === "local-bridge" && (
            <LocalBridgeVisibilitySettingsView
              value={draftPayload.localBridgeVisibility}
              fieldErrors={fieldErrors}
              disabled={saving || publishing}
              onChange={(patch) => updateDraft(
                current => ({ ...current, payload: { ...current.payload, localBridgeVisibility: { ...current.payload.localBridgeVisibility, ...patch } } }),
                fieldPaths("localBridgeVisibility", patch)
              )}
            />
          )}
          {section === "live-cards" && (
            <LiveCardsSettingsView
              value={draftPayload.liveCards}
              fieldErrors={fieldErrors}
              disabled={saving || publishing}
              onChange={(patch) => updateDraft(
                current => ({ ...current, payload: { ...current.payload, liveCards: { ...current.payload.liveCards, ...patch } } }),
                fieldPaths("liveCards", patch)
              )}
            />
          )}
          {section === "conversation-security-review" && (
            <ConversationSecurityReviewSettingsView
              value={draftPayload.conversationSecurityReview}
              publishedValue={publishedPayload?.conversationSecurityReview}
              fieldErrors={fieldErrors}
              disabled={saving || publishing}
              onChange={updateDraftConversationSecurityReview}
            />
          )}
          {section === "organization-defaults" && (
            <OrganizationDefaultsView value={draftPayload.organizationDefaults} fieldErrors={fieldErrors} disabled={saving || publishing} onChange={updateDraftOrganization} />
          )}
          {section === "usage-governance" && <UsageGovernanceSettingsView />}
          {section === "admin-email-notifications" && (
            <AdminEmailNotificationSettingsView
              value={draftPayload.adminEmailNotifications}
              disabled={saving || publishing}
              onChange={updateDraftAdminEmailNotifications}
            />
          )}
          {section === "publish-history" && (
            <PublishHistoryView draftMeta={draftMeta} publishedMeta={publishedMeta} />
          )}
        </div>

        {/* Footer Actions */}
        {isDraftBackedSection ? (
          <div className="admin-floating-action-bar">
            <div style={{ fontSize: 13, color: 'var(--admin-color-subtle)' }}>
              自动保存草稿于 {formatLocalDateTime(draftMeta.updatedAt)}
            </div>
            <Space>
              <Button disabled={loading || saving || publishing} onClick={reloadSettings}>
                放弃更改
              </Button>
              <Button 
                type="default" 
                icon={<Save size={16} />} 
                disabled={saving || publishing} 
                onClick={handleSaveDraft}
                loading={saving}
              >
                保存草稿
              </Button>
              <Button 
                type="primary" 
                icon={<Send size={16} />} 
                disabled={saving || publishing || changedAreaCount === 0} 
                onClick={handlePublish}
                loading={publishing}
              >
                应用并发布
              </Button>
            </Space>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export default SystemSettingsShell;
