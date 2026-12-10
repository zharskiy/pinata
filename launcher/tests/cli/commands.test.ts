import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readTextOrUndefined } from "../../../shared/helpers/index.ts";
import { run, runPinata } from "../../cli/index.ts";
import { agentVolumeName, volumePlan } from "../../container/index.ts";
import { installIdOf, LABELS } from "../../engine/index.ts";
import { registerLaunch } from "../../launches/index.ts";
import {
  launcherRoot,
  processMark,
  sha256Hex,
  shortHash,
  stateLayout,
  writeRepoRecord,
} from "../../shared/index.ts";
import { FAKE_NETWORK } from "../support/fake-backend.ts";
import { sandboxConfig } from "../support/sandbox-config.ts";
import { tempDir } from "../support/temp-dir.ts";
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

  it("names the shared pi folder", async () => {
    const { harness } = await fakeHarness();
    const agent = agentVolumeName(installIdOf(harness.stateDir));

    await run([], harness.deps);

    expect(await runPinata(["status"], harness.deps)).toBe(0);
    expect(harness.stdout().split("\n")).toContain(
      `  Pi folder:   ${agent}, shared by every folder's sandbox`,
    );
  });

  it("names a folder that is no repository a folder", async () => {
    const harness = await createHarness({ backend: () => createFakeBackend().backend });
    const folder = join(harness.root, "workspace");

    await mkdir(folder, { recursive: true });

    expect(await runPinata(["status"], { ...harness.deps, cwd: folder })).toBe(0);

    const lines = harness.stdout().split("\n");

    expect(lines[0]).toBe(`Pinata ${await packageVersion()} for the folder ${folder}.`);
    expect(lines).toContain("  Launches:    none");
  });

  it("reports every launch container of this folder, and no relay", async () => {
    const { fake, harness } = await fakeHarness();
    const id = fake.addContainer({
      name: "pinata-repo",
      labels: {
        [LABELS.managed]: "true",
        [LABELS.role]: "agent",
        [LABELS.repoHash]: sha256Hex(harness.repoRoot),
        [LABELS.imageDigest]: "sha256:one",
        [LABELS.launchId]: "00000000000000aa",
      },
      state: "running",
      image: "sha256:image-one",
    });

    fake.addContainer({
      name: "pinata-relay-repo",
      labels: {
        [LABELS.managed]: "true",
        [LABELS.role]: "relay",
      },
      state: "running",
      image: "relay",
    });

    expect(await runPinata(["status"], harness.deps)).toBe(0);

    const lines = harness.stdout().split("\n");

    expect(lines.filter((line) => /^ {2}(Containers:| {11})/.test(line))).toEqual([
      `  Containers:  ${id}, running, launch 00000000000000aa, digest sha256:one, sessions in the sandbox volume`,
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

  it("reports the live launches of the install with their folders, and the active grants", async () => {
    const harness = await createHarness();
    const other = "e".repeat(64);

    await writeRepoRecord(harness.stateDir, sha256Hex(harness.repoRoot), harness.repoRoot);

    await registerLaunch(harness.stateDir, {
      ...(await processMark()),
      launchId: "00000000000000e1",
      pid: process.pid,
      repoHash: other,
      startedAt: 1_700_000_000_000,
    });

    await registerLaunch(harness.stateDir, {
      ...(await processMark()),
      launchId: "0123456789abcdef",
      pid: process.pid,
      repoHash: sha256Hex(harness.repoRoot),
      startedAt: 1_700_000_000_000,
    });

    await runPinata(["egress", "allow", "docs.example.test"], harness.deps);

    expect(await runPinata(["status"], harness.deps)).toBe(0);

    const lines = harness.stdout().split("\n");

    expect(lines.slice(-4)).toEqual([
      `  Launches:  00000000000000e1, pid ${process.pid}, since 2023-11-14T22:13:20.000Z, in repository ${shortHash(other)}`,
      `             0123456789abcdef, pid ${process.pid}, since 2023-11-14T22:13:20.000Z, in ${harness.repoRoot}`,
      "  Grants:    docs.example.test",
      "",
    ]);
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
      "  Written back:  settings.json: defaultProvider, defaultModel, defaultThinkingLevel, enabledModels, hideThinkingBlock, quietStartup, collapseChangelog, lastChangelogVersion, doubleEscapeAction, treeFilterMode, steeringMode, followUpMode",
    ]);
    expect(closing.slice(-2)).toEqual(["                 pi-footer.json: layout (from the config)", ""]);
  });

  it("says when nothing is written back", async () => {
    const harness = await createHarness();

    await harness.writeJson(harness.userConfigFile, { writeBack: { enabled: false } });

    expect(await runPinata(["config"], harness.deps)).toBe(0);
    expect(harness.stdout()).toMatch(/\n {2}Written back: {2}nothing\n$/);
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

  it("removes the container of a repository no live launch uses, then the relay, network and proxy of the idle install", async () => {
    const { fake, harness } = await fakeHarness();
    const orphan = "b".repeat(64);
    const id = await orphanOf(fake, orphan);

    fake.addContainer({ name: "unrelated", labels: {}, state: "running", image: "x" });

    expect(await sweepNow(harness.deps)).toBe(0);
    expect(fake.containers.has(id)).toBe(false);
    expect(fake.relays.size).toBe(0);
    expect(fake.networks.has(FAKE_NETWORK)).toBe(false);
    expect(harness.proxyStops()).toBe(1);
    expect(harness.stdout()).toContain(`removed container pinata-${orphan.slice(0, 12)} (${id})\n`);
    expect([...fake.containers.values()].map((entry) => entry.summary.name)).toEqual(["unrelated"]);
  });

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

  it("forgets a repository whose root no longer exists, with its state, and keeps its volumes", async () => {
    const { fake, harness } = await fakeHarness();
    const gone = tempDir("gone-repo");
    const hash = sha256Hex(gone);
    const files = stateLayout(harness.stateDir).repo(hash);

    await harness.writeJson(files.record, { root: gone });

    await fake.backend.ensureVolume("pinata-agent-gone");

    await rm(gone, { recursive: true, force: true });

    expect(await sweepNow(harness.deps)).toBe(0);
    expect(await readTextOrUndefined(files.record)).toBeUndefined();
    expect(fake.volumes.has("pinata-agent-gone")).toBe(true);
    expect(harness.stdout()).toContain(`forgot ${gone}, which no longer exists\n`);
  });

  it("removes this install's idle sandbox images and what earlier versions left, and keeps the current image, images in use and foreign ones", async () => {
    const { fake, harness } = await fakeHarness({ fake: { localImages: { "foreign:1": "sha256:foreign" } } });
    const managed = { [LABELS.managed]: "true" };
    const own = { ...managed, [LABELS.install]: installIdOf(harness.stateDir) };
    const dangling = fake.plantImage([], own);
    const used = fake.plantImage(["pinata-sandbox:used"], own);
    const current = fake.plantImage(["pinata-sandbox:current"], own);
    const theirs = fake.plantImage(["pinata-sandbox:theirs"], {
      ...managed,
      [LABELS.install]: "otherinstall",
    });

    fake.plantImage(["pinata-base:local"], managed);

    fake.plantImage(["pinata-layer:old"], managed);

    fake.ageImages(2 * 60 * 60);

    fake.addContainer({ name: "running", labels: {}, state: "running", image: used });

    await harness.writeJson(stateLayout(harness.stateDir).imageRecord, {
      tag: "pinata-sandbox:current",
      id: current,
    });

    expect(await sweepNow(harness.deps)).toBe(0);
    expect([...fake.imageRemovals].sort()).toEqual(
      [dangling, "pinata-base:local", "pinata-layer:old"].sort(),
    );
    expect(harness.stdout()).toContain(`removed image ${dangling.replace(/^sha256:/, "").slice(0, 12)}\n`);
    expect(harness.stdout()).toContain("removed image pinata-layer:old\n");
    expect((await fake.backend.listImages()).map((image) => image.id)).toEqual(
      expect.arrayContaining([used, current, theirs, "sha256:image-foreign"]),
    );
  });

  it("removes untagged images of any install over three days old in the daily collection", async () => {
    const { fake, harness } = await fakeHarness();
    const parent = fake.plantImage([], { [LABELS.install]: "otherinstall" });
    const child = fake.plantImage([], {}, parent);

    fake.ageImages(3 * 24 * 60 * 60);

    const young = fake.plantImage([], {});

    expect(await sweepNow(harness.deps)).toBe(0);
    expect(fake.imageRemovals).toEqual([child, parent]);
    expect(harness.stdout()).toContain("removed 2 untagged build images\n");
    expect((await fake.backend.listImages()).map((image) => image.id)).toEqual([young]);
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

  it("leaves the daily collection due when it ran without an engine, as under pinata stop of a stopped VM", async () => {
    const harness = await createHarness();

    expect(await runPinata(["stop"], harness.deps)).toBe(0);
    expect(await readTextOrUndefined(stateLayout(harness.stateDir).gcRecord)).toBeUndefined();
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

  it("removes no volume in the daily collection", async () => {
    const { fake, harness } = await fakeHarness();

    await fake.backend.ensureVolume("pinata-agent-other");

    expect(await sweepNow(harness.deps)).toBe(0);
    expect(fake.volumes.has("pinata-agent-other")).toBe(true);
  });
});

describe("pinata help and version", () => {
  it("prints the launcher version from the package manifest", async () => {
    const harness = await createHarness();

    expect(await runPinata(["--version"], harness.deps)).toBe(0);
    expect(harness.stdout()).toBe(`${await packageVersion()}\n`);
  });

  it("lists every pinata command in one list", async () => {
    const harness = await createHarness();

    expect(await runPinata(["help"], harness.deps)).toBe(0);

    const listed = harness
      .stdout()
      .split("\n")
      .map((line) => /^pinata (\S+)/.exec(line)?.[1])
      .filter((command) => command !== undefined);

    expect([...new Set(listed)]).toEqual([
      "install",
      "update",
      "uninstall",
      "init",
      "status",
      "list",
      "config",
      "egress",
      "restart",
      "stop",
      "doctor",
      "--version",
      "help",
    ]);
  });

  it("says in the uninstall help what stays", async () => {
    const harness = await createHarness();

    expect(await runPinata(["help"], harness.deps)).toBe(0);
    expect(
      harness
        .stdout()
        .split("\n")
        .filter((line) => line.startsWith("pinata uninstall"))
        .map((line) => line.replace(/ {2,}/, "  ")),
    ).toEqual([
      "pinata uninstall [--sandbox]  remove the sandbox VM, pinata's state, its links, its shell and git config blocks and its package in host pi; your config, sessions, pi and colima stay; --sandbox removes only the sandbox VM, the pi script and pinata's state, so pi runs host pi",
    ]);
  });

  it("prints usage for help and for a bare pinata", async () => {
    const harness = await createHarness();

    expect(await runPinata(["help"], harness.deps)).toBe(0);
    expect(await runPinata([], harness.deps)).toBe(0);
    expect(harness.stdout().match(/pinata doctor/g)).toHaveLength(2);
    expect(harness.stdout()).toContain("pinata restart  ");
  });

  const readmeRows = async () => {
    const readme = await readFile(join(launcherRoot(), "README.md"), "utf8");
    const start = readme.indexOf("| command | what it does |");
    const table = readme.slice(start, readme.indexOf("\n\n", start));
    const rows = table
      .split("\n")
      .slice(2)
      .filter((line) => line.startsWith("| `"));

    return rows.map((row) => {
      const [command = "", description = ""] = row
        .slice(2, -2)
        .replaceAll("\\|", "\u0000")
        .split(" | ")
        .map((cell) => cell.replaceAll("\u0000", "|"));

      return {
        commands: [...command.matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? ""),
        description: description.replaceAll("`", ""),
      };
    });
  };

  it("lists every command of the README table with the same description, in aligned columns", async () => {
    const harness = await createHarness();

    await runPinata(["help"], harness.deps);

    const lines = harness.stdout().trimEnd().split("\n");
    const rows = await readmeRows();
    const described = (command: string) => lines.find((line) => line.startsWith(`${command}  `));
    const columns = new Set(lines.map((line) => /^\S.*?\S {2,}(?=\S)/.exec(line)?.[0].length));

    expect(rows.flatMap((row) => row.commands).filter((command) => described(command) === undefined)).toEqual(
      [],
    );
    expect(
      rows
        .filter((row) => row.commands.length === 1)
        .filter((row) => !described(row.commands[0] ?? "")?.endsWith(`  ${row.description}`))
        .map((row) => row.commands[0]),
    ).toEqual([]);
    expect(columns.size).toBe(1);
    expect(lines).toHaveLength(rows.flatMap((row) => row.commands).length);
  });
});
