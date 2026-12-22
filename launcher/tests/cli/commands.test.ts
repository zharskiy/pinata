import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readTextOrUndefined } from "../../../shared/helpers/index.ts";
import { run, runPinata } from "../../cli/index.ts";
import { agentVolumeName, volumePlan } from "../../container/index.ts";
import { installIdOf, LABELS } from "../../engine/index.ts";
import { registerLaunch } from "../../launches/index.ts";
import { launcherRoot, processMark, sha256Hex, stateLayout } from "../../shared/index.ts";
import { sandboxConfig } from "../support/sandbox-config.ts";
import { createFakeBackend, createHarness, fakeHarness, sweepNow } from "./harness.ts";

const packageVersion = async () =>
  (JSON.parse(await readFile(join(launcherRoot(), "..", "package.json"), "utf8")) as { version: string })
    .version;

describe("pinata status", () => {
  it("reports runtime, proxy and image, and no container once the last session exited", async () => {
    const { harness } = await fakeHarness();

    await run([], harness.deps);

    expect(await runPinata(["status"], harness.deps)).toBe(0);

    const lines = harness.stdout().split("\n");

    expect(lines).toEqual([
      `Pinata ${await packageVersion()} for the repository ${harness.repoRoot}.`,
      "  Runtime:     socket /fake/docker.sock",
      "  Containers:  none",
      `  Pi folder:   ${agentVolumeName(installIdOf(harness.stateDir))}, shared by every folder's sandbox`,
      "  Proxy:       stopped",
      expect.stringMatching(/^ {2}Image: {7}pinata-sandbox:[0-9a-f]{12} sha256:image-built-1$/),
      "  Launches:    none",
      "  Grants:      none",
      "",
    ]);
  });

  it("reports the install's proxy without its token", async () => {
    const harness = await createHarness({
      proxy: { read: async () => ({ pid: 11, port: 4001, start: "", inputHash: "input" }) },
    });

    expect(await runPinata(["status"], harness.deps)).toBe(0);

    const proxies = harness
      .stdout()
      .split("\n")
      .filter((line) => line.startsWith("  Proxy:"));

    expect(proxies).toEqual(["  Proxy:     pid 11, port 4001"]);
  });

  it("still reports the proxy and image without a reachable engine", async () => {
    const fake = createFakeBackend();
    const down = { ...fake.backend, detect: async () => ({ available: false, reason: "socket missing" }) };
    const harness = await createHarness({ backend: () => down });

    expect(await runPinata(["status"], harness.deps)).toBe(0);
    expect(harness.stdout().split("\n").slice(1)).toEqual([
      "  Runtime:   the sandbox VM engine is unreachable at ~/.colima/pinata/docker.sock: socket missing",
      "  Proxy:     stopped",
      "  Image:     not built yet",
      "  Launches:  none",
      "  Grants:    none",
      "",
    ]);
  });
});

describe("pinata config", () => {
  it("prints the effective config followed by the source of each key", async () => {
    const harness = await createHarness();

    await harness.writeJson(harness.userConfigFile, { terminal: { clipboard: false } });

    expect(await runPinata(["config"], harness.deps)).toBe(0);

    const output = harness.stdout();
    const json = output.slice(0, output.indexOf("\n\n"));

    expect(JSON.parse(json).terminal.clipboard).toBe(false);
    expect(output.slice(json.length).split("\n").slice(0, 3)).toEqual([
      "",
      "",
      `${harness.userConfigFile} sets terminal.clipboard, workspaceRoot; every other key has its default value.`,
    ]);
  });

  it("lists the effective write-back keys of each file with their source", async () => {
    const harness = await createHarness();

    await harness.writeJson(harness.userConfigFile, {
      writeBack: {
        exclude: { "settings.json": ["theme"] },
        add: { "pi-footer.json": { layout: { type: "json" } } },
      },
    });

    expect(await runPinata(["config"], harness.deps)).toBe(0);
    const closing = harness.stdout().split("\n\n").at(-1)?.split("\n") ?? [];

    expect(closing.slice(0, 2)).toEqual([
      `${harness.userConfigFile} sets workspaceRoot, writeBack.add, writeBack.exclude; every other key has its default value.`,
      expect.stringMatching(/^ {2}Written back: {2}settings\.json: \S/),
    ]);
    expect(closing.slice(-2)).toEqual(["                 pi-footer.json: layout (from the config)", ""]);
  });

  it("only shows the config and refuses any other option", async () => {
    const harness = await createHarness();

    expect(await runPinata(["config", "set", "terminal.clipboard", "false"], harness.deps)).toBe(1);
    expect(harness.stderr()).toContain('pinata: unknown config option "set"\n');
    expect(harness.stderr()).toContain("  hint: pinata config\n");
  });
});

describe("the sweep", () => {
  const orphanOf = async (
    fake: ReturnType<typeof createFakeBackend>,
    repoHash: string,
    launchId = "00000000000000ff",
  ) => {
    await fake.backend.prepareRelay({ hostPort: 3128, imageId: "relay", preamble: "PINATA test" });

    return fake.addContainer({
      name: `pinata-${repoHash.slice(0, 12)}`,
      labels: {
        [LABELS.managed]: "true",
        [LABELS.role]: "agent",
        [LABELS.repoHash]: repoHash,
        [LABELS.launchId]: launchId,
      },
      state: "running",
      image: "x",
    });
  };

  it("keeps the proxy, relay and container of a repository whose session is still preparing", async () => {
    const { fake, harness } = await fakeHarness();
    const repo = sha256Hex(harness.repoRoot);

    await registerLaunch(harness.stateDir, {
      ...(await processMark()),
      launchId: "00000000000000bb",
      pid: process.pid,
      repoHash: repo,
      startedAt: 1,
    });

    const id = await orphanOf(fake, repo, "00000000000000bb");

    expect(await sweepNow(harness.deps)).toBe(0);
    expect(harness.proxyStops()).toBe(0);
    expect(fake.containers.has(id)).toBe(true);
    expect(fake.relays.size).toBe(1);
  });

  it("prints the images the daily collection removed", async () => {
    const { fake, harness } = await fakeHarness();
    const parent = fake.plantImage([], { [LABELS.install]: "otherinstall" });

    fake.plantImage([], {}, parent);

    fake.plantImage(["pinata-layer:old"], { [LABELS.managed]: "true" });

    fake.ageImages(3 * 24 * 60 * 60);

    expect(await sweepNow(harness.deps)).toBe(0);
    expect(harness.stdout()).toContain("removed image pinata-layer:old\n");
    expect(harness.stdout()).toContain("removed 2 untagged build images\n");
  });

  it("records the daily collection and goes on with untagged images when removing pinata's images fails", async () => {
    const fake = createFakeBackend();
    const harness = await createHarness({
      backend: () => ({
        ...fake.backend,
        listImages: async () => {
          throw new Error("engine: timed out");
        },
      }),
    });
    const leftover = fake.plantImage([], {});

    fake.ageImages(3 * 24 * 60 * 60);

    expect(await sweepNow(harness.deps)).toBe(0);
    expect(harness.stderr()).toContain(
      "pinata: warning: unused images were not all removed: engine: timed out\n",
    );
    expect(fake.imageRemovals).toEqual([leftover]);
    expect(JSON.parse(await readFile(stateLayout(harness.stateDir).gcRecord, "utf8"))).toHaveProperty(
      "lastRun",
    );
  });

  const tokenOf = async (stateDir: string) => {
    const token = stateLayout(stateDir).proxy.token;

    await mkdir(join(token, ".."), { recursive: true });

    await writeFile(token, "f".repeat(64));

    return token;
  };

  it("runs the host side of the sweep when the VM is stopped", async () => {
    const harness = await createHarness();
    const token = await tokenOf(harness.stateDir);

    expect(await sweepNow(harness.deps)).toBe(0);
    expect(harness.proxyStops()).toBe(1);
    expect(await readTextOrUndefined(token)).toBeUndefined();
    expect(harness.stderr()).not.toContain("unreachable");
  });

  it("keeps the pi folder every folder's sandbox shares when the repository that made it is gone", async () => {
    const { fake, harness } = await fakeHarness();
    const agent = agentVolumeName(installIdOf(harness.stateDir));

    await run([], harness.deps);

    await rm(harness.repoRoot, { recursive: true, force: true });

    expect(await sweepNow(harness.deps)).toBe(0);
    expect(fake.volumes.has(agent)).toBe(true);
  });

  it("keeps the volumes of a repository that still exists after its container is removed", async () => {
    const { fake, harness } = await fakeHarness();

    await run([], harness.deps);

    const [agent = ""] = volumePlan(sandboxConfig(), harness.stateDir).map((volume) => volume.name);

    expect(await sweepNow(harness.deps)).toBe(0);
    expect(fake.containers.size).toBe(0);
    expect(fake.volumes.has(agent)).toBe(true);
  });
});

describe("pinata help and version", () => {
  it("prints the launcher version from the package manifest", async () => {
    const harness = await createHarness();

    expect(await runPinata(["--version"], harness.deps)).toBe(0);
    expect(harness.stdout()).toBe(`${await packageVersion()}\n`);
  });

  it("prints usage for help and for a bare pinata", async () => {
    const harness = await createHarness();

    expect(await runPinata(["help"], harness.deps)).toBe(0);
    expect(await runPinata([], harness.deps)).toBe(0);
    expect(harness.stdout().match(/pinata doctor/g)).toHaveLength(2);
    expect(harness.stdout()).toContain("pinata restart  ");
  });
});
