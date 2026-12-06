import { useEffect, useState } from "react";
import { Alert, Button, Select } from "antd";
import { fetchAdminUsers } from "../admin/api";

/** Picks users by login email: searches active users by name or email, and accepts a typed email. */
export function UserEmailPicker({ id, value, disabled, onChange }: {
  id: string;
  value: string[];
  disabled?: boolean;
  onChange(emails: string[]): void;
}) {
  const [options, setOptions] = useState<Array<{ value: string; label: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [search, setSearch] = useState("");
  useEffect(() => {
    let alive = true;
    setLoading(true); setFailed(false);
    void fetchAdminUsers().then(result => {
      if (!alive) return;
      const users = result.users.filter(user => user.effective.status === "active" && user.synced.email);
      setOptions([...new Map(users.map(user => {
        const email = user.synced.email!.trim().toLowerCase();
        return [email, { value: email, label: `${user.synced.displayName || email} · ${email}` }] as const;
      })).values()]);
    }).catch(() => { if (alive) setFailed(true); }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [revision]);
  const typedEmail = search.trim().toLowerCase();
  const selectableOptions = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(typedEmail) && !options.some(option => option.value === typedEmail)
    ? [...options, { value: typedEmail, label: typedEmail }]
    : options;
  return <>
    {failed ? <Alert type="warning" showIcon message="用户列表暂时无法加载，仍可直接填写登录邮箱。" action={<Button size="small" onClick={() => setRevision(old => old + 1)}>重试</Button>} style={{ marginBottom: 16 }} /> : null}
    <Select id={id} mode="multiple" showSearch searchValue={search} onSearch={setSearch} value={value} options={selectableOptions} loading={loading} disabled={disabled} optionFilterProp="label" notFoundContent="未找到用户，可填写完整登录邮箱" placeholder="搜索用户或填写登录邮箱" style={{ width: "100%" }} onChange={emails => { setSearch(""); onChange([...new Set(emails.map(email => email.trim().toLowerCase()).filter(Boolean))]); }} />
  </>;
}
