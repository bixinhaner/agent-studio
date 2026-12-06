import { Form, Radio } from "antd";
import type { SystemSettingsFieldErrors, SystemSettingsLocalBridgeVisibility } from "./types";
import { UserEmailPicker } from "./UserEmailPicker";

export function LocalBridgeVisibilitySettingsView({ value, fieldErrors, disabled, onChange }: {
  value: SystemSettingsLocalBridgeVisibility;
  fieldErrors: SystemSettingsFieldErrors;
  disabled?: boolean;
  onChange(patch: Partial<SystemSettingsLocalBridgeVisibility>): void;
}) {
  const emailErrors = Object.entries(fieldErrors).filter(([key]) => key.startsWith("localBridgeVisibility.emails")).map(([, message]) => message);
  return <section className="resource-center-section">
    <div className="resource-center-section-header"><div>
      <h3>本机文件夹入口</h3>
      <p>控制哪些用户能在 Portal 看到“使用电脑文件夹”和“我的电脑”。</p>
    </div></div>
    <Form layout="vertical" style={{ maxWidth: 680 }}>
      <Form.Item label="入口可见范围" validateStatus={fieldErrors["localBridgeVisibility.mode"] ? "error" : undefined} help={fieldErrors["localBridgeVisibility.mode"]}>
        <Radio.Group value={value.mode} disabled={disabled} onChange={event => onChange({ mode: event.target.value })} options={[
          { label: "不显示", value: "hidden" }, { label: "指定用户", value: "selected" }, { label: "所有用户", value: "all" }
        ]} />
      </Form.Item>
      {value.mode === "selected" ? (
        <Form.Item label="可见用户" htmlFor="local-bridge-visible-users" validateStatus={emailErrors.length ? "error" : undefined} help={emailErrors.length ? emailErrors.join("；") : undefined} extra="按姓名或邮箱搜索，也可以输入登录邮箱后按回车。名单为空时，所有用户均不显示入口。">
          <UserEmailPicker id="local-bridge-visible-users" value={value.emails} disabled={disabled} onChange={emails => onChange({ emails })} />
        </Form.Item>
      ) : null}
      <p style={{ color: "var(--admin-color-subtle)" }}>点击“应用并发布”后生效，无需重新部署。用户刷新 Portal 或回到页面时会更新入口。</p>
      <p style={{ color: "var(--admin-color-subtle)" }}>这里只控制界面展示，已有连接、任务绑定和后端执行权限保持不变。</p>
    </Form>
  </section>;
}
