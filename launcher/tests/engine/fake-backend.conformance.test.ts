import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ContainerSpec } from "../../engine/index.ts";
import { execCapture } from "../../engine/index.ts";
import { LauncherError } from "../../shared/index.ts";
import { createFakeBackend, FAKE_INSTALL } from "../support/fake-backend.ts";
import { fileTempDir } from "../support/temp-dir.ts";
import { runBackendConformance } from "./conformance.ts";

const PULLABLE = "example.test/pinata:1";

const REPO_A = "a".repeat(64);

runBackendConformance("fake backend", { describe, it, expect, beforeAll, afterAll }, async () => {
  const guestAgentDir = fileTempDir("fake-guest");
  const fake = createFakeBackend({ registry: { [PULLABLE]: `sha256:${"c".repeat(64)}` }, guestAgentDir });

  return {
    backend: fake.backend,
    install: FAKE_INSTALL,
    pullableImage: PULLABLE,
    runnableImage: PULLABLE,
    networks: {
      has: async (name) => fake.hasNetwork(name),
      remove: async (name) => fake.dropNetwork(name),
      plantForeign: async (name) => fake.plantForeignNetwork(name),
    },
  };
});

const specFor = (name: string, repoHash = REPO_A): ContainerSpec => ({
  name,
  image: PULLABLE,
  labels: { "pinata.repo-hash": repoHash },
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
});

const execSpec = (containerId: string, script: string) => ({
  containerId,
  command: ["sh", "-c", script],
  env: {},
  workdir: "/",
});

describe("fake backend contract", () => {
  it("refuses exec on a container that is not running", async () => {
    const fake = createFakeBackend();
    const { id } = await fake.backend.createContainer(specFor("stopped"));

    await expect(execCapture(fake.backend, execSpec(id, "true"))).rejects.toThrow(
      `container ${id} is not running`,
    );

    await fake.backend.startContainer(id);

    await fake.backend.stopContainer(id);

    await expect(execCapture(fake.backend, execSpec(id, "true"))).rejects.toBeInstanceOf(LauncherError);
  });
});
