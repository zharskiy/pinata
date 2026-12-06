import { isPlainObject } from "../../helpers/index.ts";
import type { CredentialRule } from "../config/index.ts";
import {
  HOST_MCP_NAME,
  HOST_MCP_TARGETS,
  type HostMcpRoute,
  hostMcpName,
  isHostMcpPath,
} from "../shared/index.ts";
import type { JanitorCommand } from "./janitor.ts";

export const DAEMON_FAILURE_TAG = "pinata-proxy failed:";

export interface EgressSettings {
  allow: string[];
  deny: string[];
  privateHosts: string[];
  derivedHosts: string[];
  hostMcp: HostMcpRoute[];
}

export interface ProxyInput extends EgressSettings {
  token: string;
  rules: CredentialRule[];
  envSecrets: Record<string, string>;
  parentEnv: Record<string, string>;
  parentAuth?: string;
  extraCa: boolean;
  piCommand: string[];
  hostAgentDir: string;
  accessLogLimit: number;
}

export interface ProxyRecord {
  pid: number;
  boot: number;
  start: string;
  port: number;
  inputHash: string;
}

export const egressSettingsOf = (input: EgressSettings): EgressSettings => ({
  allow: input.allow,
  deny: input.deny,
  privateHosts: input.privateHosts,
  derivedHosts: input.derivedHosts,
  hostMcp: input.hostMcp,
});

const isTextList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === "string");

const isPort = (value: unknown) =>
  Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 65535;

const isHostMcpRoute = (value: unknown) =>
  isPlainObject(value) &&
  typeof value.name === "string" &&
  HOST_MCP_NAME.test(value.name) &&
  value.host === hostMcpName(value.name) &&
  isHostMcpPath(value.path) &&
  isPlainObject(value.target) &&
  typeof value.target.host === "string" &&
  HOST_MCP_TARGETS.includes(value.target.host) &&
  isPort(value.target.port);

const routesOf = (value: unknown): HostMcpRoute[] | undefined => {
  if (value === undefined) {
    return [];
  }

  return Array.isArray(value) && value.every(isHostMcpRoute)
    ? value.map((route: HostMcpRoute) => ({
        name: route.name,
        host: route.host,
        path: route.path,
        target: { host: route.target.host, port: route.target.port },
      }))
    : undefined;
};

export const parseEgressSettings = (
  value: Record<string, unknown> | undefined,
): EgressSettings | undefined => {
  const hostMcp = routesOf(value?.hostMcp);

  return value !== undefined &&
    hostMcp !== undefined &&
    isTextList(value.allow) &&
    isTextList(value.deny) &&
    isTextList(value.privateHosts) &&
    isTextList(value.derivedHosts)
    ? egressSettingsOf({ ...(value as unknown as EgressSettings), hostMcp })
    : undefined;
};

export interface DaemonInput {
  input: ProxyInput;
  inputHash: string;
  janitor?: JanitorCommand;
  idleMs?: number;
}
