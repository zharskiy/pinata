import { afterEach, describe, expect, it } from "vitest";
import { createBackend } from "../../cli/index.ts";
import { installIdOf } from "../../engine/index.ts";
import { createFakeEngine, type FakeEngine } from "../support/fake-engine.ts";
import { createFakeRunner } from "../support/fake-runner.ts";

const IMAGE = "example.test/pinata:1";

const DIGEST = `sha256:${"d".repeat(64)}`;

const engines: FakeEngine[] = [];

const backendOn = async (diskUsage?: unknown) => {
  const engine = await createFakeEngine({ registry: { [IMAGE]: DIGEST }, diskUsage });

  engines.push(engine);

  const backend = createBackend({
    home: "/nonexistent",
    stateDir: "/nonexistent",
    socketPath: engine.socketPath,
    runner: createFakeRunner(() => undefined).runner,
  });

  return { engine, backend };
};

afterEach(async () => {
  await Promise.all(engines.splice(0).map((engine) => engine.close()));
});

describe("engine leftovers", () => {
  it("reads volume sizes from the engine's disk usage, in the current and the older shape", async () => {
    const current = await backendOn({
      VolumeUsage: { Items: [{ Name: "pinata-agent-x", UsageData: { Size: 42 } }] },
    });
    const older = await backendOn({ Volumes: [{ Name: "pinata-agent-x", UsageData: { Size: 7 } }] });

    await current.backend.ensureVolume("pinata-agent-x");

    await older.backend.ensureVolume("pinata-agent-x");

    expect(await current.backend.volumeUsage()).toEqual([
      { name: "pinata-agent-x", install: installIdOf("/nonexistent"), inUse: false, sizeBytes: 42 },
    ]);
    expect((await older.backend.volumeUsage())[0]?.sizeBytes).toBe(7);
  });

  it("lists volumes without sizes when the engine has no disk usage, or reports a size as unknown", async () => {
    const missing = await backendOn();
    const unknown = await backendOn({
      VolumeUsage: { Items: [{ Name: "pinata-agent-x", UsageData: { Size: -1 } }] },
    });

    await missing.backend.ensureVolume("pinata-agent-x");

    await unknown.backend.ensureVolume("pinata-agent-x");

    expect(await missing.backend.volumeUsage()).toEqual([
      { name: "pinata-agent-x", install: installIdOf("/nonexistent"), inUse: false },
    ]);
    expect((await unknown.backend.volumeUsage())[0]).not.toHaveProperty("sizeBytes");
  });

  it("removes one image without its parents and lists every image, not only the heads", async () => {
    const { engine, backend } = await backendOn();

    await backend.removeImageAlone(DIGEST);

    await backend.listImageTree();

    const removal = engine.requests.find((request) => request.method === "DELETE");
    const listing = engine.requests.find((request) => request.path === "/images/json");

    expect(removal?.query.get("noprune")).toMatch(/^(1|true)$/);
    expect(listing?.query.get("all")).toMatch(/^(1|true)$/);
  });
});
