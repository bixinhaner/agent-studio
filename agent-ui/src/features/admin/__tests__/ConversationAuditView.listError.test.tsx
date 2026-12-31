import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ConversationAuditView } from "../ConversationAuditView";

vi.mock("../../auth/AuthProvider", async (load) => ({
  ...(await load<object>()),
  useAuth: () => ({ user: { role: "super_admin" } })
}));

describe("conversation list loading", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("explains a failed load and recovers on retry", async () => {
    let fail = true;
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    vi.stubGlobal("fetch", vi.fn(async () => fail
      ? new Response(JSON.stringify({ detail: "数据库繁忙" }), { status: 500, headers: { "content-type": "application/json" } })
      : new Response(JSON.stringify({ conversations: [], page: { page: 1, pageSize: 20, totalItems: 0, totalPages: 1 } }), { status: 200, headers: { "content-type": "application/json" } })));
    render(<ConversationAuditView />);

    expect(await screen.findByText("会话列表加载失败")).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: /重\s*试/ }));
    await vi.waitFor(() => expect(screen.queryByText("会话列表加载失败")).toBeNull());
  });
});
