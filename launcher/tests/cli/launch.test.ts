import { EventEmitter } from "node:events";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type Backend, run } from "../../cli/index.ts";
import { LABELS } from "../../engine/index.ts";
import { LauncherError } from "../../shared/index.ts";
import { FAKE_NETWORK } from "../support/fake-backend.ts";
import {
  createFakeBackend,
  createHarness,
  fakeHarness,
  holdLaunch,
  isPiSession,
  piSession,
  piSessions,
  unreachable,
} from "./harness.ts";

const PREPARING = "preparing the sandbox, one time";

const occurrences = (text: string, line: string) => text.split("\n").filter((entry) => entry === line).length;

describe("pi [args]", () => {
  it("prepares once on the cold path, streaming the build steps, then starts again without image work", async () => {
    const { fake, harness } = await fakeHarness({ fake: { exec: (spec) => (isPiSession(spec) ? 3 : 0) } });

    expect(await run(["--model", "x"], harness.deps)).toBe(3);
    expect(occurrences(harness.stderr(), PREPARING)).toBe(1);
    expect(occurrences(harness.stderr(), "pinata: build: Step 1/1")).toBe(1);
    expect(fake.builds.map((build) => build.tag)).toEqual([
      expect.stringMatching(/^pinata-sandbox:[0-9a-f]{12}$/),
    ]);

    const packs = harness.calls.filter((call) => call.file === "npm").length;

    expect(await run(["chat", "hello"], harness.deps)).toBe(3);
    expect(occurrences(harness.stderr(), PREPARING)).toBe(1);
    expect(fake.builds).toHaveLength(1);
    expect(harness.calls.filter((call) => call.file === "npm")).toHaveLength(packs);
    expect(fake.containers.size).toBe(0);

    const last = piSession(fake)?.spec;

    expect(last?.command.slice(-3)).toEqual(["pi", "chat", "hello"]);
    expect(last?.command).toContain(harness.cwd);
  });

  describe("at a terminal", () => {
    const ERASE = "\r\u001b[2K";

    const screenOf = (text: string) =>
      text.split("\n").map((line) => line.slice(line.lastIndexOf("\r") + 1).replaceAll("\u001b[2K", ""));

    const terminalLaunch = async (
      build: (report: (step: string) => void, signals: EventEmitter) => Promise<void>,
    ) => {
      const signals = new EventEmitter();
      const fake = createFakeBackend({ exec: (spec) => (isPiSession(spec) ? 3 : 0) });
      const backend: Backend = {
        ...fake.backend,
        buildImage: async (context, tag, options = {}) => {
          await build((step) => options.progress?.(step), signals);

          return fake.backend.buildImage(context, tag, { ...options, progress: undefined });
        },
      };
      const harness = await createHarness({ backend: () => backend });

      harness.deps.signals = signals;

      (harness.deps.stderr as { isTTY?: boolean }).isTTY = true;

      const code = await run([], harness.deps);

      return { code, stderr: harness.stderr() };
    };

    it("draws the build steps in place on one line and erases it when the build ends", async () => {
      const { code, stderr } = await terminalLaunch(async (report) => {
        ["Step 1/3", "Step 2/3", "Step 3/3"].forEach(report);
      });

      expect(code).toBe(3);
      expect(stderr).toContain(
        `${PREPARING}\n${ERASE}pinata: build: Step 1/3${ERASE}pinata: build: Step 2/3${ERASE}pinata: build: Step 3/3${ERASE}`,
      );
      expect(screenOf(stderr).filter((line) => line.includes("pinata: build:"))).toEqual([]);
    });

    it("erases the step line when the build fails, so the error starts on its own line", async () => {
      const { code, stderr } = await terminalLaunch(async (report) => {
        report("Step 1/3");

        throw new LauncherError("the build broke");
      });

      expect(code).toBe(1);
      expect(stderr).toContain(`${ERASE}pinata: build: Step 1/3${ERASE}`);
      expect(screenOf(stderr)).toContain("pinata: the build broke");
      expect(screenOf(stderr).filter((line) => line.includes("pinata: build:"))).toEqual([]);
    });

    it("prints the stop line on its own line above the step line on Ctrl-C during the build", async () => {
      const { code, stderr } = await terminalLaunch(async (report, signals) => {
        report("Step 1/3");

        signals.emit("SIGINT");

        report("Step 2/3");
      });

      expect(code).toBe(130);
      expect(stderr).toContain(
        `${ERASE}pinata: build: Step 1/3${ERASE}pinata: stopping; a step that cannot be interrupted finishes first\n${ERASE}pinata: build: Step 1/3${ERASE}pinata: build: Step 2/3`,
      );
      expect(screenOf(stderr)).toContain(
        "pinata: stopping; a step that cannot be interrupted finishes first",
      );
      expect(screenOf(stderr).filter((line) => line.includes("pinata: build:"))).toEqual([]);
    });
  });

  it("mounts the repository at its host path, routes through the proxy and trusts the launcher CA without a credential rule, for the denial page", async () => {
    const { fake, harness } = await fakeHarness();

    await run([], harness.deps);

    const [container] = fake.created;
    const mounts = container?.spec?.mounts ?? [];

    expect(fake.routes).toEqual([
      {
        hostPort: 3128,
        imageId: container?.spec?.image,
        preamble: expect.stringMatching(/^PINATA [0-9a-f]{64}$/),
      },
    ]);
    expect(container?.spec?.network).toEqual({
      kind: "internal",
      name: FAKE_NETWORK,
    });

    expect(mounts).toContainEqual({
      source: harness.repoRoot,
      target: harness.repoRoot,
      readOnly: false,
      kind: "bind",
    });
    expect(mounts.some((mount) => mount.target.startsWith("/etc/ssl"))).toBe(false);
    expect(container?.spec?.env.HTTPS_PROXY).toBe("http://pinata-proxy:3128");
    expect(container?.spec?.env.HTTP_PROXY).toBe(container?.spec?.env.HTTPS_PROXY);
    expect(container?.spec?.env.NODE_EXTRA_CA_CERTS).toBe("/etc/ssl/certs/ca-certificates.crt");
    expect(
      Object.keys(fake.builds.at(-1)?.files ?? {}).filter((name) => name.startsWith("proxy-ca/proxy-")),
    ).toHaveLength(1);
  });

  it("passes the terminal variables to pi's exec, not the container, and gives each launch its own container", async () => {
    const { fake, harness } = await fakeHarness({ env: { TERM_PROGRAM: "first" } });

    await holdLaunch(harness);

    await run([], harness.deps);

    const [container] = fake.created;

    harness.deps.env.TERM_PROGRAM = "second";

    harness.deps.env.TERM = "xterm-kitty";

    await run([], harness.deps);

    const piExecs = piSessions(fake);

    expect(container?.spec?.env.TERM).toBeUndefined();
    expect(container?.spec?.env.TERM_PROGRAM).toBeUndefined();
    expect(piExecs.map((exec) => exec.spec.env)).toEqual([
      {
        TERM: "xterm-256color",
        TERM_PROGRAM: "first",
        PINATA_LAUNCH_ID: expect.stringMatching(/^[0-9a-f]{16}$/),
        PINATA_SESSION_NOTICE: "",
      },
      {
        TERM: "xterm-kitty",
        TERM_PROGRAM: "second",
        PINATA_LAUNCH_ID: expect.stringMatching(/^[0-9a-f]{16}$/),
        PINATA_SESSION_NOTICE: "",
      },
    ]);
    expect(fake.created).toHaveLength(2);
    expect(new Set(fake.created.map((created) => created.spec?.labels[LABELS.launchId])).size).toBe(2);
    expect(fake.containers.size).toBe(0);
  });

  it("creates the container from the built image id", async () => {
    const { fake, harness } = await fakeHarness();

    await run([], harness.deps);

    const [container] = fake.created;

    expect(container?.spec?.image).toBe("sha256:image-built-1");
  });

  it("refuses when no backend is available", async () => {
    const down = unreachable(createFakeBackend().backend);
    const harness = await createHarness({ backend: () => down });

    expect(await run([], harness.deps)).toBe(1);
    expect(harness.stderr()).toContain(
      "pinata: the sandbox VM engine is unreachable at ~/.colima/pinata/docker.sock",
    );
    expect(harness.stderr()).toContain("  hint: ");
    expect(harness.stderr()).not.toContain("--no-sandbox");
  });

  it("fails closed when the proxy cannot start", async () => {
    const { fake, harness } = await fakeHarness({
      proxy: {
        ensure: async () => {
          throw new LauncherError("the pinata egress proxy did not become healthy", "see proxy.log");
        },
      },
    });

    expect(await run([], harness.deps)).toBe(1);
    expect(harness.stderr()).toContain("the egress proxy could not start, refusing to run without it");
    expect(harness.stderr()).toContain("  hint: see proxy.log");
    expect(fake.containers.size).toBe(0);
    expect(fake.execs).toHaveLength(0);
  });

  it("refuses a folder outside the workspace root before any discovery", async () => {
    const { fake, harness } = await fakeHarness();
    const elsewhere = join(harness.root, "elsewhere");

    await mkdir(elsewhere);

    await harness.writeJson(harness.userConfigFile, { workspaceRoot: elsewhere });

    expect(await run([], harness.deps)).toBe(1);
    expect(harness.stderr()).toContain(
      [
        `pinata: ${harness.repoRoot} is outside the workspace root (workspaceRoot: ${elsewhere})`,
        "  hint: start pi inside it, or point workspaceRoot at a folder that holds the project",
      ].join("\n"),
    );
    expect(harness.calls.filter((call) => call.file === "git")).toEqual([]);
    expect(fake.execs).toHaveLength(0);
  });

  it("refuses a host launch outside the workspace root", async () => {
    const harness = await createHarness();
    const elsewhere = join(harness.root, "elsewhere");

    await mkdir(elsewhere);

    await harness.writeJson(harness.userConfigFile, { workspaceRoot: elsewhere });

    expect(await run(["--no-sandbox"], harness.deps)).toBe(1);
    expect(harness.stderr()).toContain(`pinata: ${harness.repoRoot} is outside the workspace root`);
    expect(harness.calls.filter((call) => call.interactive)).toEqual([]);
  });

  it("runs a host launch while workspaceRoot is not set, as no VM is involved", async () => {
    const harness = await createHarness({ workspaceRoot: false });

    expect(await run(["--no-sandbox", "-p", "hi"], harness.deps)).toBe(0);
    expect(harness.calls.find((entry) => entry.interactive)?.args).toEqual(["-p", "hi"]);
  });

  it("refuses a sandbox launch while workspaceRoot is not set, before any VM work", async () => {
    const { fake, harness } = await fakeHarness({ workspaceRoot: false });

    expect(await run([], harness.deps)).toBe(1);
    expect(harness.stderr()).toContain(
      [
        "pinata: config: workspaceRoot is not set, so pi has no folder it may start in",
        `  hint: run pinata init, or set workspaceRoot in ${harness.userConfigFile} to the folder that holds your projects`,
      ].join("\n"),
    );
    expect(harness.calls.filter((call) => call.file === "colima" || call.interactive)).toEqual([]);
    expect(fake.execs).toHaveLength(0);
  });

  it("refuses the home dir as the workspace root at launch, before any VM work", async () => {
    const { fake, harness } = await fakeHarness();
    const root = harness.deps.home;

    await harness.writeJson(harness.userConfigFile, { workspaceRoot: root });

    expect(await run([], harness.deps)).toBe(1);
    expect(harness.stderr()).toContain(
      [
        `pinata: config: workspaceRoot: ${root} is the home dir or holds it, which would share all of it with the sandbox VM`,
        "  hint: point workspaceRoot at the folder that holds your projects, not at your home or above it",
      ].join("\n"),
    );
    expect(harness.calls.filter((call) => call.file === "colima")).toEqual([]);
    expect(fake.execs).toHaveLength(0);
  });

  it("warns that --no-sandbox runs pi on the host, outside the sandbox", async () => {
    const harness = await createHarness();

    expect(await run(["--no-sandbox"], harness.deps)).toBe(0);
    expect(harness.stderr()).toContain(
      `pinata: warning: running ${join(harness.hostAgentDir, "bin", "pi")} on the host, outside the sandbox`,
    );
  });
});
