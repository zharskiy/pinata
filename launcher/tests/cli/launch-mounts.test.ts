import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { run, runPinata } from "../../cli/index.ts";
import { hostSessionsDir } from "../../workspace/index.ts";
import { git } from "../support/git.ts";
import { type createFakeBackend, fakeHarness } from "./harness.ts";

const commandsOf = (fake: ReturnType<typeof createFakeBackend>) =>
  fake.execs.map((exec) => exec.spec.command);

const isPi = (command: string[]) => command.includes("pi");

const MAVEN = { target: "~/.m2/repository", source: "~/.m2/repository" };

const MARKER = "/home/pi/.m2/repository/.pinata-seeded";

const isMarkerCheck = (command: string[]) => command[0] === "test" && command[2] === MARKER;

describe("setup", () => {
  it("runs each command in the agent container after the hand-over and before pi, as pi runs", async () => {
    const { fake, harness } = await fakeHarness();

    await harness.writeJson(harness.userConfigFile, {
      mounts: { volumes: ["/opt/data"] },
      setup: [
        ["npm", "ci"],
        ["sh", "-c", "make init"],
      ],
    });

    expect(await run([], harness.deps)).toBe(0);

    const commands = commandsOf(fake);
    const handover = commands.findIndex(
      (command) => command[0] === "/bin/sh" && command[2]?.startsWith("/bin/chown") === true,
    );
    const first = commands.findIndex((command) => command[0] === "npm");
    const second = commands.findIndex((command) => command[0] === "sh" && command[2] === "make init");
    const pi = commands.findIndex(isPi);
    const setupExec = fake.execs[first]?.spec;
    const piExec = fake.execs[pi]?.spec;

    expect(handover).toBeGreaterThanOrEqual(0);
    expect([handover < first, first < second, second < pi]).toEqual([true, true, true]);
    expect(setupExec?.workdir).toBe(harness.repoRoot);
    expect(setupExec?.user).toBeUndefined();
    expect(setupExec?.containerId).toBe(piExec?.containerId);
    expect([...Object.keys(setupExec?.env ?? {}), "PINATA_SESSION_NOTICE"].sort()).toEqual(
      Object.keys(piExec?.env ?? {}).sort(),
    );
  });

  it("stops the launch when a command fails, naming it and its exit code, and never starts pi", async () => {
    const { fake, harness } = await fakeHarness({
      fake: { exec: (spec) => (spec.command[0] === "make" ? 2 : undefined) },
    });

    await harness.writeJson(harness.userConfigFile, {
      setup: [
        ["make", "init"],
        ["npm", "ci"],
      ],
    });

    expect(await run([], harness.deps)).not.toBe(0);
    expect(harness.stderr()).toContain("pinata: setup: make init exited with code 2, so pi did not start\n");
    expect(harness.stderr()).toContain("hint: fix or remove that command in setup");
    expect(commandsOf(fake).some(isPi)).toBe(false);
    expect(commandsOf(fake).some((command) => command[0] === "npm")).toBe(false);
    expect(fake.containers.size).toBe(0);
  });

  it("is skipped by the doctor, with the volume sources", async () => {
    const { fake, harness } = await fakeHarness();

    await harness.writeJson(harness.userConfigFile, {
      mounts: { volumes: [MAVEN] },
      setup: [["make", "init"]],
    });

    await runPinata(["doctor"], harness.deps);

    expect(commandsOf(fake).some((command) => command[0] === "make")).toBe(false);
    expect(commandsOf(fake).some(isMarkerCheck)).toBe(false);
  });
});

describe("mounts.volumes source", () => {
  it("checks the marker after the hand-over and before setup and pi, and copies nothing when it is there", async () => {
    const { fake, harness } = await fakeHarness({
      fake: { exec: (spec) => (isMarkerCheck(spec.command) ? 0 : undefined) },
    });

    await mkdir(join(harness.deps.home, ".m2", "repository"), { recursive: true });

    await harness.writeJson(harness.userConfigFile, {
      mounts: { volumes: [MAVEN] },
      setup: [["npm", "ci"]],
    });

    expect(await run([], harness.deps)).toBe(0);

    const commands = commandsOf(fake);
    const handover = commands.findIndex(
      (command) => command[0] === "/bin/sh" && command[2]?.startsWith("/bin/chown") === true,
    );
    const check = commands.findIndex(isMarkerCheck);
    const setup = commands.findIndex((command) => command[0] === "npm");
    const pi = commands.findIndex(isPi);

    expect(handover).toBeGreaterThanOrEqual(0);
    expect([handover < check, check < setup, setup < pi]).toEqual([true, true, true]);
    expect(commands.some((command) => command[0] === "tar")).toBe(false);
    expect(harness.stderr()).not.toContain("copying");
  });

  it("gives one notice for a missing source and still runs setup and pi", async () => {
    const { fake, harness } = await fakeHarness({
      fake: { exec: (spec) => (isMarkerCheck(spec.command) ? 1 : undefined) },
    });

    await harness.writeJson(harness.userConfigFile, {
      mounts: { volumes: [MAVEN] },
      setup: [["npm", "ci"]],
    });

    expect(await run([], harness.deps)).toBe(0);
    expect(harness.stderr()).toContain(
      "pinata: warning: ~/.m2/repository was not copied into the volume at ~/.m2/repository (~/.m2/repository does not exist); the next launch tries again\n",
    );
    expect(commandsOf(fake).some((command) => command[0] === "dd")).toBe(false);
    expect(commandsOf(fake).some((command) => command[0] === "npm")).toBe(true);
    expect(commandsOf(fake).some(isPi)).toBe(true);
  });

  it("refuses the home dir and a source inside the repository, before it calls the engine", async () => {
    const { fake, harness } = await fakeHarness();

    await harness.writeJson(harness.userConfigFile, {
      mounts: { volumes: [{ target: "/opt/home", source: "~" }] },
    });

    expect(await run([], harness.deps)).toBe(1);
    expect(harness.stderr()).toContain(
      "pinata: config: mounts.volumes[0].source: ~ is the home dir or holds it, which would copy all of it into the sandbox",
    );

    await harness.writeJson(harness.userConfigFile, {
      mounts: { volumes: [{ target: "/opt/repo", source: harness.repoRoot }] },
    });

    expect(await run([], harness.deps)).toBe(1);
    expect(harness.stderr()).toContain(
      `pinata: config: mounts.volumes[0].source: ${harness.repoRoot} overlaps ${harness.repoRoot}, which the sandbox already mounts`,
    );
    expect(fake.created).toEqual([]);
  });

  it("refuses a source inside the git common dir of a linked worktree, which the workspace root holds", async () => {
    const { fake, harness } = await fakeHarness({ workspaceRoot: "worktrees" });
    const main = join(harness.root, "worktrees", "main");
    const linked = { root: join(harness.root, "worktrees", "linked"), commonDir: join(main, ".git") };

    await mkdir(main, { recursive: true });

    await git(main, ["init", "--quiet"]);

    await git(main, ["commit", "--quiet", "--allow-empty", "-m", "init"]);

    await git(main, ["worktree", "add", "--quiet", linked.root]);

    const inside = join(linked.commonDir, "reference");

    await mkdir(inside);

    await harness.writeJson(harness.userConfigFile, {
      mounts: { volumes: [{ target: "/etc/reference", source: inside }] },
    });

    expect(await run([], { ...harness.deps, cwd: linked.root })).toBe(1);
    expect(harness.stderr()).toContain(
      `pinata: config: mounts.volumes[0].source: ${inside} overlaps ${join(harness.root, "worktrees")}, which the sandbox already mounts`,
    );
    expect(fake.created).toEqual([]);
  });

  it("refuses a source inside the host sessions dir", async () => {
    const { fake, harness } = await fakeHarness();
    const sessions = hostSessionsDir(harness.hostAgentDir, harness.repoRoot);
    const inside = join(sessions, "reference");

    await mkdir(inside, { recursive: true });

    await harness.writeJson(harness.userConfigFile, {
      mounts: { volumes: [{ target: "/etc/reference", source: inside }] },
    });

    expect(await run([], harness.deps)).toBe(1);
    expect(harness.stderr()).toContain(
      `pinata: config: mounts.volumes[0].source: ${inside} overlaps pi's directory (${join(harness.deps.home, ".pi")})`,
    );
    expect(fake.created).toEqual([]);
  });
});
