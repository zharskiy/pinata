import { createBackend } from "../../cli/index.ts";
import type { ContainerSpec } from "../../engine/index.ts";
import { createFakeEngine } from "./fake-engine.ts";
import { createFakeRunner } from "./fake-runner.ts";

const IMAGE = "example.test/pinata:1";

const DIGEST = `sha256:${"b".repeat(64)}`;

export const createdBodyOf = async (spec: ContainerSpec) => {
  const engine = await createFakeEngine({ registry: { [IMAGE]: DIGEST } });

  try {
    const backend = createBackend({
      home: "/nonexistent",
      stateDir: "/nonexistent",
      socketPath: engine.socketPath,
      runner: createFakeRunner(() => undefined).runner,
    });

    await backend.pullImage(IMAGE);
    await backend.createContainer({ ...spec, image: IMAGE });

    return engine.createdBodies.at(-1)?.body as { HostConfig: { Tmpfs: unknown } };
  } finally {
    await engine.close();
  }
};
