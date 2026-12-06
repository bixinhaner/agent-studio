import { Form, Radio } from "antd";
import type { SystemSettingsFieldErrors, SystemSettingsLiveCards } from "./types";
import { UserEmailPicker } from "./UserEmailPicker";

/** Product name of the A2UI-based answer cards, shown in the admin console. */
export const LIVE_CARDS_NAME = "Live Cards";

export function LiveCardsSettingsView({ value, fieldErrors, disabled, onChange }: {
  value: SystemSettingsLiveCards;
  fieldErrors: SystemSettingsFieldErrors;
  disabled?: boolean;
  onChange(patch: Partial<SystemSettingsLiveCards>): void;
}) {
  const emailErrors = Object.entries(fieldErrors).filter(([key]) => key.startsWith("liveCards.emails")).map(([, message]) => message);
  const showList = value.mode === "selected" || value.mode === "internal";
  return <section className="resource-center-section">
    <div className="resource-center-section-header"><div>
      <h3>{LIVE_CARDS_NAME}</h3>
      <p>
        Portal 回答里的结构化内容以原生界面呈现：结论卡、指标、对比、诊断、清单、可调参数的计算器、图表、图片和视频等，由助手按内容自行设计。
        基于 Google 开源的 A2UI v1.0 协议。
      </p>
    </div></div>
    <Form layout="vertical" style={{ maxWidth: 680 }}>
      <Form.Item label="启用范围" validateStatus={fieldErrors["liveCards.mode"] ? "error" : undefined} help={fieldErrors["liveCards.mode"]}>
        <Radio.Group value={value.mode} disabled={disabled} onChange={event => onChange({ mode: event.target.value })} options={[
          { label: "关闭", value: "off" },
          { label: "指定用户", value: "selected" },
          { label: "内部用户", value: "internal" },
          { label: "所有用户", value: "all" }
        ]} />
      </Form.Item>
      {showList ? (
        <Form.Item
          label={value.mode === "internal" ? "另外启用的用户" : "启用用户"}
          htmlFor="live-cards-users"
          validateStatus={emailErrors.length ? "error" : undefined}
          help={emailErrors.length ? emailErrors.join("；") : undefined}
          extra={value.mode === "internal"
            ? "内部组织用户和品牌员工都已启用；这里可以再加入个别外部用户。"
            : "按姓名或邮箱搜索，也可以输入登录邮箱后按回车。名单为空时，所有用户均不启用。"}
        >
          <UserEmailPicker id="live-cards-users" value={value.emails} disabled={disabled} onChange={emails => onChange({ emails })} />
        </Form.Item>
      ) : null}
      <p style={{ color: "var(--admin-color-subtle)" }}>点击“应用并发布”后，从用户的下一条消息开始生效，无需重新部署。</p>
      <p style={{ color: "var(--admin-color-subtle)" }}>只影响 Portal 站内聊天；钉钉、Zendesk、CREST 和 API 渠道不受影响。关闭后，对话里已有的卡片仍正常显示。</p>
    </Form>
  </section>;
}
