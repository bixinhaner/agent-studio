import http from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";

import {
  CODEX_RUNTIME_ERROR_CODE,
  CodexRuntimeUserError
} from "../../codex-runtime-user-error.js";
import type { IntegrationInstanceRepositoryDb } from "../../persistence/integration-instance-repository.js";
import { createActionConnectorRuntimeRouter } from "./routes.js";
import type { ActionConnectorCodexRunnerInput } from "./runtime.js";

function createRouterApp(codexRunner: (input: ActionConnectorCodexRunnerInput) => Promise<void>) {
  const db = {
    integrationInstance: {
      findUnique: async () => ({
        id: "connector-1",
        type: "action_connector",
        status: "active",
        name: "Operations",
        slug: "operations",
        organizationId: "org-1"
      })
    },
    integrationInstanceConfig: {
      findUnique: async () => ({
        config: {
          displayName: "Operations"
        }
      })
    }
  } as unknown as IntegrationInstanceRepositoryDb;
  const app = express();
  app.use(express.json());
  app.use(createActionConnectorRuntimeRouter({
    db,
    codexRunner
  }));
  return app;
}

function createApp(locale: string) {
  return request(createRouterApp(async () => {
    throw new CodexRuntimeUserError(CODEX_RUNTIME_ERROR_CODE.AI_SERVICE_BUSY);
  }))
    .post("/connector-1/chat/stream")
    .set("Authorization", "Bearer delegated-token")
    .send({ message: "hello", locale });
}

describe("Action Connector runtime errors", () => {
  it("returns a stable code with a Chinese message", async () => {
    const response = await createApp("zh-CN").expect(200);

    expect(response.text).toContain('"code":"AI_SERVICE_BUSY"');
    expect(response.text).toContain('"message":"AI 服务当前繁忙，请稍后再试。"');
    expect(response.text).toContain('"retryable":true');
  });

  it("returns a stable code with an English message", async () => {
    const response = await createApp("en-US").expect(200);

    expect(response.text).toContain('"code":"AI_SERVICE_BUSY"');
    expect(response.text).toContain('"message":"The AI service is currently busy. Please try again later."');
  });
});

describe("Action Connector caller disconnect", () => {
  it("tells the runner when the external system closes its connection", async () => {
    let started!: (input: ActionConnectorCodexRunnerInput) => void;
    const running = new Promise<ActionConnectorCodexRunnerInput>((resolve) => { started = resolve; });
    let finish!: () => void;
    const finished = new Promise<void>((resolve) => { finish = resolve; });
    const server = createRouterApp(async (input) => {
      started(input);
      await finished;
    }).listen(0, "127.0.0.1");
    try {
      await new Promise((resolve) => server.once("listening", resolve));
      const call = http.request({
        host: "127.0.0.1",
        port: (server.address() as AddressInfo).port,
        path: "/connector-1/chat/stream",
        method: "POST",
        headers: { authorization: "Bearer delegated-token", "content-type": "application/json" }
      });
      call.on("error", () => undefined);
      call.end(JSON.stringify({ message: "hello", locale: "zh-CN" }));

      const signal = (await running).callerDisconnectSignal;
      expect(signal?.aborted).toBe(false);
      const aborted = new Promise((resolve) => signal?.addEventListener("abort", resolve, { once: true }));
      call.destroy();
      await aborted;
      expect(signal?.aborted).toBe(true);
    } finally {
      finish();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
