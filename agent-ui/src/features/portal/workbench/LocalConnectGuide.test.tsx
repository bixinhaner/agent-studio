import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PortalI18nProvider } from "../i18n";
import { LocalConnectGuide } from "./LocalConnectGuide";

const setAgent = (value: string) => Object.defineProperty(navigator, "userAgent", { configurable: true, value });
const originalAgent = navigator.userAgent;
afterEach(() => { cleanup(); setAgent(originalAgent); vi.restoreAllMocks(); });
function show(props: Partial<Parameters<typeof LocalConnectGuide>[0]> = {}) {
  const calls = { onOpen: vi.fn(), onPairingCode: vi.fn() };
  render(<PortalI18nProvider defaultLocale="zh-CN"><LocalConnectGuide target={null} installed={false} waiting={false} busy={false} {...calls} {...props} /></PortalI18nProvider>);
  return calls;
}
const button = (name: string) => screen.getByRole("button", { name });

describe("connect guide", () => {
  it("walks a first-time Windows user from download to choosing the folder", () => {
    setAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64)");
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const calls = show({ target: { name: "Log.zip", folder: false } });
    fireEvent.click(button("下载 Windows 版"));
    expect(click).toHaveBeenCalledOnce();
    expect(screen.getByRole("heading", { name: "打开刚下载的文件" })).toBeTruthy();
    expect(screen.getByText("如果出现提示，点「更多信息」")).toBeTruthy();
    expect(screen.queryByText("如果出现提示，点「完成」")).toBeNull();
    fireEvent.click(button("装好了，下一步"));
    expect(screen.getByRole("heading", { name: "选择「Log.zip」所在的文件夹" })).toBeTruthy();
    fireEvent.click(button("打开客户端并选择"));
    expect(calls.onOpen).toHaveBeenCalledOnce();
  });
  it("skips installing for a computer that connected before and names the dropped folder", () => {
    show({ installed: true, target: { name: "现场日志", folder: true } });
    expect(screen.getByRole("heading", { name: "选择「现场日志」文件夹" })).toBeTruthy();
    fireEvent.click(button("点了没反应？先安装客户端"));
    expect(screen.getByRole("heading", { name: "先安装客户端" })).toBeTruthy();
  });
  it("shows Mac users how to open an app that the system stopped", () => {
    setAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)");
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    show();
    fireEvent.click(button("下载 Mac 版"));
    expect(screen.getByText(/系统设置 › 隐私与安全性/)).toBeTruthy();
    expect(screen.queryByText("如果出现提示，点「更多信息」")).toBeNull();
  });
  it("shows that it is waiting for the desktop app", () => {
    show({ installed: true, waiting: true });
    expect(screen.getByRole("heading", { name: "正在等待选择文件夹" })).toBeTruthy();
    expect(button("重新打开客户端")).toBeTruthy();
  });
});
