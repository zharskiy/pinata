import type { ContainerSpec } from "../../engine/index.ts";

export const containerSpec = (overrides: Partial<ContainerSpec> = {}): ContainerSpec => ({
  name: "pinata-test",
  image: "sha256:image",
  labels: {},
  mounts: [],
  network: { kind: "none" },
  env: {},
  workdir: "/",
  readOnlyRoot: true,
  tmpfs: [],
  init: true,
  resources: { pids: 4096 },
  capabilities: ["CHOWN"],
  autoRemove: true,
  ...overrides,
});
