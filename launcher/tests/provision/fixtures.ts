import type { Backend } from "../../cli/index.ts";
import type { HostLinkGuard, SandboxStatusInput } from "../../provision/types.ts";
import { containerSpec } from "../support/container-spec.ts";

export { tempDir, writeText } from "../support/temp-dir.ts";

export const runningContainer = async (backend: Backend) => {
  const { id } = await backend.createContainer(
    containerSpec({ name: "pinata-provision", image: "pinata:test", readOnlyRoot: false }),
  );

  await backend.startContainer(id);

  return id;
};

export const NO_STATUS: SandboxStatusInput = {
  resources: { pids: 512 },
  volumes: [],
  binds: [],
  setup: [],
  services: [],
};

export const OPEN_GUARD: HostLinkGuard = {
  writable: () => undefined,
  link: () => undefined,
};
