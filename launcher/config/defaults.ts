import type { SandboxConfig } from "./types.ts";

export const DEFAULT_PIDS = 4096;

export const DEFAULT_SERVICE_USER = "1000:1000";

export const DEFAULT_READY_SECONDS = 60;

export const defaultConfig = (): SandboxConfig => ({
  image: {},
  credentials: { rules: [], derive: {} },
  egress: { allow: [], deny: [], privateHosts: [], hostMcp: [] },
  tls: { extraCa: [] },
  mounts: { volumes: [], binds: [] },
  env: { allow: [], set: {} },
  resources: { pids: DEFAULT_PIDS },
  vm: { releaseFileCache: true },
  sessions: { host: true },
  terminal: { clipboard: true },
  writeBack: { enabled: true, exclude: {}, add: {} },
  agentFiles: [],
  setup: [],
  services: [],
  update: {},
  daily: [],
});
