import { afterEach, describe, expect, it } from "vitest";
import { createBackend } from "../../cli/index.ts";
import { installIdOf } from "../../engine/index.ts";
import { createFakeEngine, type FakeEngine } from "../support/fake-engine.ts";
import { createFakeRunner } from "../support/fake-runner.ts";

const IMAGE = "example.test/pinata:1";

const DIGEST = `sha256:${"d".repeat(64)}`;

const engines: FakeEngine[] = [];

const UNTAGGED = `sha256:${"e".repeat(64)}`;

const backendOn = async (diskUsage?: unknown, imageListing?: unknown[]) => {
  const engine = await createFakeEngine({ registry: { [IMAGE]: DIGEST }, diskUsage, imageListing });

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

  it("removes an image that is still untagged by itself, without its parents", async () => {
    const { engine, backend } = await backendOn();

    engine.images.set(UNTAGGED, { Id: UNTAGGED, RepoTags: [], RepoDigests: [] });

    expect(await backend.removeUntaggedImage(UNTAGGED)).toBe(true);

    const removal = engine.requests.find((request) => request.method === "DELETE");

    expect(removal?.query.get("noprune")).toMatch(/^(1|true)$/);
    expect(engine.images.has(UNTAGGED)).toBe(false);
  });

  it("keeps an image that got a tag or a digest since the listing, and one that is gone", async () => {
    const { engine, backend } = await backendOn();
    const digested = `sha256:${"f".repeat(64)}`;

    engine.images.set(UNTAGGED, { Id: UNTAGGED, RepoTags: ["late:1"], RepoDigests: [] });

    engine.images.set(digested, { Id: digested, RepoTags: [], RepoDigests: ["example.test/late@sha256:1"] });

    expect(await backend.removeUntaggedImage(UNTAGGED)).toBe(false);
    expect(await backend.removeUntaggedImage(digested)).toBe(false);
    expect(await backend.removeUntaggedImage(`sha256:${"0".repeat(64)}`)).toBe(false);
    expect(engine.requests.filter((request) => request.method === "DELETE")).toEqual([]);
  });

  it("lists every image with its parent, a name only for a real tag or digest, and a missing or zero creation time as now", async () => {
    const listing = [
      { Id: "sha256:null-tags", RepoTags: null, Created: 100 },
      { Id: "sha256:no-tags", RepoTags: [], RepoDigests: [], ParentId: "", Created: 100 },
      {
        Id: "sha256:none-tag",
        RepoTags: ["<none>:<none>"],
        RepoDigests: ["<none>@<none>"],
        ParentId: "sha256:no-tags",
        Created: 0,
      },
      { Id: "sha256:tagged", RepoTags: ["example:1"], ParentId: "sha256:none-tag" },
      {
        Id: "sha256:digest-only",
        RepoTags: ["<none>:<none>"],
        RepoDigests: ["example@sha256:1"],
        Created: -5,
      },
    ];
    const { engine, backend } = await backendOn(undefined, listing);
    const before = Math.floor(Date.now() / 1000);
    const nodes = await backend.listImageTree();
    const after = Math.floor(Date.now() / 1000);
    const request = engine.requests.find((entry) => entry.path === "/images/json");
    const createdNow = nodes
      .filter((node) => node.created >= before && node.created <= after)
      .map((node) => node.id);

    expect(request?.query.get("all")).toMatch(/^(1|true)$/);
    expect(nodes.map(({ id, parent, named, inUse }) => ({ id, parent, named, inUse }))).toEqual([
      { id: "sha256:null-tags", parent: undefined, named: false, inUse: false },
      { id: "sha256:no-tags", parent: undefined, named: false, inUse: false },
      { id: "sha256:none-tag", parent: "sha256:no-tags", named: false, inUse: false },
      { id: "sha256:tagged", parent: "sha256:none-tag", named: true, inUse: false },
      { id: "sha256:digest-only", parent: undefined, named: true, inUse: false },
    ]);
    expect(nodes.map((node) => node.created).slice(0, 2)).toEqual([100, 100]);
    expect(createdNow).toEqual(["sha256:none-tag", "sha256:tagged", "sha256:digest-only"]);
    expect(nodes.every((node) => !("parent" in node) || node.parent !== "")).toBe(true);
  });
});
