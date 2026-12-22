import type { SandboxConfig } from "../../config/index.ts";

export const sandboxConfig = (overrides: Partial<SandboxConfig> = {}): SandboxConfig => ({
  image: {},
  credentials: { rules: [] },
  egress: { allow: ["registry.npmjs.org"], privateHosts: [], hostMcp: [] },
  tls: { extraCa: [] },
  mounts: { volumes: [] },
  setup: [],
  services: [],
  update: {},
  daily: [],
  agentFiles: [],
  env: { set: {} },
  resources: { pids: 4096 },
  vm: {},
  writeBack: { enabled: true, add: {} },
  ...overrides,
});
