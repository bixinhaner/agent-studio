import path from "node:path";
import { fileURLToPath } from "node:url";

import { bridgeOnline, clientUpdateRequired } from "./local-bridge-service.js";
import type { SystemSettingsPayload } from "./system-settings/types.js";

/**
 * Tells the model, for a portal task that runs in the cloud, that the user can
 * move it to a folder on their own computer. Only the model knows what it tried
 * and what stopped it, so it decides when this is worth mentioning; the portal
 * does not guess from paths or addresses in the message.
 *
 * What to say, and which pictures to show, lives in
 * runtime-skills/local-computer/SKILL.md (pictures: agent-ui/public/guide/local-computer).
 * Change the guidance there; this file only adds the user's current state.
 */
const moduleDir = path.dirname(fileURLToPath(import.meta.url));

export const LOCAL_COMPUTER_SKILL_DIR = path.resolve(moduleDir, "..", "runtime-skills", "local-computer");

/** Portal addresses a desktop client may connect to; other brands' portals do not offer it yet. */
export const LOCAL_COMPUTER_PORTAL_HOSTS = ["bailey.baicells.com", "aiagent.indonesiacentral.cloudapp.azure.com"];

type Device = {
  name: string;
  platform?: string | null;
  status?: string | null;
  lastSeenAt?: Date | string | null;
  clientVersion?: string | null;
  roots?: { label?: string | null; path: string }[];
};

/** Names come from the user's computer: quoted and shortened, so they stay data. */
const quoted = (value: string) => JSON.stringify(value.slice(0, 80));

function computerState(devices: Device[]): string {
  if (!devices.length) return "Not connected yet: the user has never connected a computer.";
  const describe = (device: Device) => {
    const folders = (device.roots ?? []).slice(0, 5).map((root) => quoted(root.label || root.path));
    return `${quoted(device.name)}${folders.length ? ` (folders: ${folders.join(", ")})` : ""}${clientUpdateRequired(device) ? " (must install the new version first; the same menu offers it)" : ""}`;
  };
  const online = devices.filter((device) => bridgeOnline(device));
  if (online.length) return `Online now: ${online.slice(0, 3).map(describe).join("; ")}.`;
  return `Connected before, offline now: ${devices.slice(0, 3).map(describe).join("; ")}.`;
}

export function localComputerHint(devices: Device[], host: string, skillDir: string = LOCAL_COMPUTER_SKILL_DIR): string {
  return [
    "This task runs in the cloud. You cannot see the user's computer, and some of their intranet addresses do not connect from here.",
    "The user can switch this conversation to a folder on their own computer; you could then use its files, commands and network.",
    `Mention this only when something that only their computer can reach really blocks the request: a file or folder that exists only there, work to be done on that computer, or an intranet address you tried and could not connect to. Then read ${path.join(skillDir, "SKILL.md")} and guide the user as it says, instead of only asking for uploads or screenshots.`,
    "Do not mention it when you can do the work here, when paths or addresses are only part of a log, config, code or question, or when you already explained it in this conversation.",
    `The user's computer: ${computerState(devices)}`,
    `Picture address: https://${host}/guide/local-computer`
  ].join(" ");
}

/** Hidden hints for one portal turn: empty when the task already works on a computer or the option is not offered. */
export async function portalLocalComputerHints(
  db: any,
  input: {
    userId: string;
    email?: string | null;
    threadId: string;
    host?: string | null;
    visibility: SystemSettingsPayload["localBridgeVisibility"];
  }
): Promise<string[]> {
  const host = input.host?.trim().toLowerCase().replace(/:\d+$/, "") ?? "";
  if (!LOCAL_COMPUTER_PORTAL_HOSTS.includes(host)) return [];
  const email = input.email?.trim().toLowerCase();
  const { mode, emails } = input.visibility;
  if (mode !== "all" && !(mode === "selected" && email && emails.includes(email))) return [];
  try {
    const [binding, devices] = await Promise.all([
      db.localBridgeBinding.findUnique({ where: { threadId: input.threadId }, select: { id: true } }),
      db.localBridgeDevice.findMany({
        where: { userId: input.userId, status: "active" },
        include: { roots: true },
        orderBy: { lastSeenAt: { sort: "desc", nulls: "last" } },
        take: 5
      })
    ]);
    return binding ? [] : [localComputerHint(devices, host)];
  } catch (error) {
    // Guidance is optional; a failed lookup must never stop the answer.
    console.warn("[local-computer-hint] lookup failed", error instanceof Error ? error.message : error);
    return [];
  }
}
