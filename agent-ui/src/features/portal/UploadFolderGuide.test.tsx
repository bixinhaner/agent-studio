import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Attachment } from "@assistant-ui/react";
import { localizedUploadFailureMessage } from "./attachment-upload-messages";
import { PortalI18nProvider } from "./i18n";
import { uploadFailureFromResponse } from "./portal-attachment-upload";
import { UploadFolderGuide } from "./UploadFolderGuide";
import { failedUploadGuideReason, isSlowUpload, rememberDroppedFolders, useUploadGuide, type GuidedAttachment } from "./upload-folder-guide";
import { LocalWorkspaceContext, OPEN_LOCAL_FOLDERS_EVENT } from "./workbench/LocalWorkspace";

beforeAll(() => {
  Object.defineProperty(window, "matchMedia", { configurable: true, value: vi.fn(() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

const sized = (name: string, bytes: number) => Object.defineProperty(new File(["x"], name, { lastModified: 1 }), "size", { value: bytes });
const failed = (file: File, uploadFailureCode: string) => ({ id: file.name, name: file.name, type: "file", file, uploadFailureCode, status: { type: "incomplete", reason: "error" } }) as unknown as GuidedAttachment;
const running = (file: File, progress: number) => ({ id: file.name, name: file.name, type: "file", file, status: { type: "running", reason: "uploading", progress } }) as unknown as Attachment;
const MB = 1024 * 1024;

describe("when the computer folder is offered", () => {
  it("covers folders, oversized files and uploads that ran out of time", () => {
    expect(failedUploadGuideReason(failed(sized("BlqLogFile", 0), "network"))).toBe("folder");
    expect(failedUploadGuideReason(failed(sized("a.zip", 600 * MB), "too-large"))).toBe("too-large");
    expect(failedUploadGuideReason(failed(sized("a.log", 4 * MB), uploadFailureFromResponse(408, "").uploadFailureCode))).toBe("failed");
    expect(failedUploadGuideReason(failed(sized("a.zip", 80 * MB), "network"))).toBe("failed");
  });
  it("stays out of the way for small network blips, empty files and sign-in problems", () => {
    expect(failedUploadGuideReason(failed(sized("a.txt", 2000), "network"))).toBeNull();
    expect(failedUploadGuideReason(failed(sized("launcher.log", 0), "request"))).toBeNull();
    expect(failedUploadGuideReason(failed(sized("a.zip", 80 * MB), "auth"))).toBeNull();
  });
  it("recognizes a dropped folder even when the browser reports a size", () => {
    const folder = sized("mac-folder", 96);
    rememberDroppedFolders({ items: [{ kind: "file", webkitGetAsEntry: () => ({ isDirectory: true }), getAsFile: () => folder }] } as unknown as DataTransfer);
    expect(failedUploadGuideReason(failed(folder, "network"))).toBe("folder");
  });
  it("explains folders and empty files without suggesting a network problem", () => {
    const t = ((key: string) => key) as never;
    expect(localizedUploadFailureMessage(failed(sized("logs", 0), "network"), t)).toBe("thread.uploadFolderError");
    expect(localizedUploadFailureMessage(failed(sized("a.log", 0), "request"), t)).toBe("thread.uploadEmptyError");
    expect(localizedUploadFailureMessage(failed(sized("a.log", 10), "network"), t)).toBe("thread.uploadNetworkError");
  });
  it("projects slow uploads only after enough time to judge", () => {
    expect(isSlowUpload(10_000, 0.01, 80 * MB)).toBe(false);
    expect(isSlowUpload(30_000, 0.05, 80 * MB)).toBe(true);
    expect(isSlowUpload(30_000, 0.5, 80 * MB)).toBe(false);
  });
  it("shows a slow upload hint and respects the choice to keep uploading", () => {
    vi.useFakeTimers();
    const items = [running(sized("big.zip", 80 * MB), 0.02)];
    const { result } = renderHook(() => useUploadGuide(items));
    expect(result.current.guide).toBeNull();
    act(() => { vi.advanceTimersByTime(24_000); });
    expect(result.current.guide?.reason).toBe("slow");
    act(() => result.current.keepUploading("big.zip"));
    expect(result.current.guide).toBeNull();
  });
});

function show(local: Record<string, unknown>, reason: "folder" | "failed" = "folder") {
  const calls = { onUseFolder: vi.fn(), onRetry: vi.fn(), onRemove: vi.fn(), onKeepUploading: vi.fn() };
  const context = { enabled: true, showEntry: true, running: false, selection: null, devices: [], begin: vi.fn(), ...local };
  render(<PortalI18nProvider defaultLocale="zh-CN"><LocalWorkspaceContext.Provider value={context as never}>
    <UploadFolderGuide guide={{ attachment: failed(sized("logs", 0), "network"), reason }} {...calls} />
  </LocalWorkspaceContext.Provider></PortalI18nProvider>);
  return { ...calls, begin: context.begin };
}
const useFolder = () => screen.getByRole("button", { name: "从我的电脑读取" }) as HTMLButtonElement;

describe("computer folder guide", () => {
  it("starts the install and connect steps for a first-time user", () => {
    const calls = show({});
    expect(screen.getByText(/在电脑上安装客户端/)).toBeTruthy();
    fireEvent.click(useFolder());
    expect(calls.onUseFolder).toHaveBeenCalledOnce();
    expect(calls.begin).toHaveBeenCalledWith({ name: "logs", folder: true });
  });
  it("opens the existing folder menu when a computer is already connected", () => {
    const opened = vi.fn(); window.addEventListener(OPEN_LOCAL_FOLDERS_EVENT, opened, { once: true });
    const calls = show({ devices: [{ id: "pc" }] });
    fireEvent.click(useFolder());
    expect(opened).toHaveBeenCalledOnce();
    expect(calls.begin).not.toHaveBeenCalled();
  });
  it("names the folder this task already uses and allows it while running", () => {
    show({ running: true, selection: { label: "现场日志" }, devices: [{ id: "pc" }] });
    expect(screen.getByText(/「现场日志」/)).toBeTruthy();
    expect(useFolder().disabled).toBe(false);
  });
  it("explains why switching is unavailable while an answer is running", () => {
    show({ running: true });
    expect(useFolder().disabled).toBe(true);
    expect(screen.getByText(/停止当前任务后可以切换目录/)).toBeTruthy();
  });
  it("offers another upload after a failed one", () => {
    const calls = show({}, "failed");
    fireEvent.click(screen.getByRole("button", { name: "重新上传" }));
    expect(calls.onRetry).toHaveBeenCalledOnce();
  });
});
