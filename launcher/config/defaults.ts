import { isPlainObject } from "../../shared/helpers/index.ts";
import type { SandboxConfig, UserConfig } from "./types.ts";

export const DEFAULT_PIDS = 4096;

export const DEFAULT_READY_SECONDS = 60;

export const withDefaults = (user: UserConfig = {}): SandboxConfig => ({
  image: { ...user.image },
  credentials: { rules: user.credentials?.rules ?? [] },
  egress: { allow: [], privateHosts: [], hostMcp: [], ...user.egress },
  tls: { extraCa: user.tls?.extraCa ?? [] },
  ...(user.workspaceRoot === undefined ? {} : { workspaceRoot: user.workspaceRoot }),
  mounts: { volumes: user.mounts?.volumes ?? [] },
  env: { set: user.env?.set ?? {} },
  resources: { pids: DEFAULT_PIDS, ...user.resources },
  vm: { ...user.vm },
  writeBack: { enabled: true, add: {}, ...user.writeBack },
  agentFiles: user.agentFiles ?? [],
  setup: user.setup ?? [],
  services: user.services ?? [],
  update: { ...user.update },
  daily: user.daily ?? [],
});

export const configuredKeys = (user: UserConfig = {}) =>
  Object.entries(user)
    .filter(([key]) => key !== "$schema")
    .flatMap(([key, value]) =>
      isPlainObject(value) ? Object.keys(value).map((child) => `${key}.${child}`) : [key],
    )
    .sort();
