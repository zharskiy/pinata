import { lstat, mkdir, readFile, realpath, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { run } from "../../cli/index.ts";
import type { DenialRecord } from "../../proxy/index.ts";
import { repoHash, writeRepoRecord } from "../../shared/index.ts";
import { expectNoLeak } from "../support/expect-no-leak.ts";
import { exists, tempDir, writeExecutable, writeText } from "../support/temp-dir.ts";
import { createFakeBackend, createHarness, fakeHarness, isPiSession, renderDirOf } from "./harness.ts";

const REAL_KEY = "real-secret-value-1234567890";
const REAL_COOKIE = "real-cookie-value-0987654321";

const denial = (host: string, port: number, rule = "egress.allow", reason = "not allowed"): DenialRecord => ({
  time: 1_700_000_000_500,
  host,
  port,
  rule,
  reason,
});

describe("pi launch wiring", () => {
  it("gives the relay, not the container, the proxy's token", async () => {
    const { fake, harness } = await fakeHarness();

    await run([], harness.deps);

    const [container] = fake.created;
    const [route] = fake.routes;
    const [input] = harness.proxyInputs;
    const env = Object.values(container?.spec?.env ?? {});

    expect(input?.token).toMatch(/^[0-9a-f]{64}$/);
    expect(route?.preamble).toBe(`PINATA ${input?.token}`);
    expect(container?.spec?.env.HTTPS_PROXY).toBe("http://pinata-proxy:3128");
    expect(env.filter((value) => value.includes(input?.token ?? "-"))).toEqual([]);
  });

  it("hands env secrets to the proxy, not to the container", async () => {
    const { fake, harness } = await fakeHarness({ env: { CORP_TOKEN: REAL_KEY } });

    await harness.writeJson(join(harness.hostAgentDir, "mcp.json"), {
      mcpServers: {
        corp: { url: "https://corp.example.test/mcp", headers: { Authorization: "$CORP_TOKEN" } },
      },
    });

    expect(await run([], harness.deps)).toBe(0);
    expect(harness.proxyInputs.map((input) => Object.values(input.envSecrets))).toEqual([[REAL_KEY]]);

    await expectNoLeak(fake, renderDirOf(harness), [REAL_KEY]);
  });

  it("hands the env parent proxy's credentials to the proxy input and its address without them", async () => {
    const { fake, harness } = await fakeHarness({
      env: { HTTPS_PROXY: "http://corp:p%40ss@proxy.example.test:8080" },
    });

    expect(await run([], harness.deps)).toBe(0);

    expect(harness.proxyInputs.map((input) => input.parentAuth)).toEqual(["corp:p@ss"]);
    expect(harness.proxyInputs.map((input) => input.parentEnv.HTTPS_PROXY)).toEqual([
      "http://proxy.example.test:8080",
    ]);

    await expectNoLeak(fake, renderDirOf(harness), ["p@ss", "p%40ss"]);
  });

  it("runs no git that lies in a folder a sandbox has run in", async () => {
    const { harness } = await fakeHarness();
    const sandboxed = join(harness.root, "sandboxed");

    await writeExecutable(join(sandboxed, "bin", "git"));

    await writeRepoRecord(harness.stateDir, repoHash(sandboxed), sandboxed);

    harness.deps.env.PATH = join(sandboxed, "bin");

    expect(await run([], harness.deps)).toBe(0);
    expect(harness.calls.filter((call) => call.file.endsWith("/git"))).toEqual([]);
  });

  it("runs no git that lies in the host sessions folder", async () => {
    const { harness } = await fakeHarness();
    const planted = join(harness.hostAgentDir, "sessions", "--planted--", "bin");

    await writeExecutable(join(planted, "git"));

    harness.deps.env.PATH = planted;

    expect(await run([], harness.deps)).toBe(0);
    expect(harness.calls.filter((call) => call.file.endsWith("/git"))).toEqual([]);
  });

  it("renders host auth.json with placeholders into a read-only render mount", async () => {
    const { fake, harness } = await fakeHarness();

    await harness.writeJson(join(harness.hostAgentDir, "auth.json"), {
      example: { type: "api_key", key: REAL_KEY },
      login: { type: "oauth", access: REAL_KEY, refresh: REAL_KEY, expires: 1, sessionCookie: REAL_COOKIE },
    });

    await run([], harness.deps);

    const [container] = fake.created;
    const renderDir = renderDirOf(harness);
    const rendered = await readFile(join(renderDir, "auth.json"), "utf8");

    expect(container?.spec?.mounts).toContainEqual({
      source: renderDir,
      target: "/opt/pinata/render",
      readOnly: true,
      kind: "bind",
    });
    expect(JSON.parse(rendered).example.key).toMatch(/^pinata-[0-9a-f]{24}$/);

    await expectNoLeak(fake, renderDir, [REAL_KEY, REAL_COOKIE]);
  });

  it("names the mounted workspace root, not the repo root, in the default context file", async () => {
    const { harness } = await fakeHarness({ workspaceRoot: "projects" });
    const app = join(harness.root, "projects", "app");

    await mkdir(app, { recursive: true });

    await run([], { ...harness.deps, cwd: app });

    const text = await readFile(join(renderDirOf(harness), "AGENTS.md"), "utf8");

    expect(text).toContain(`\`${join(harness.root, "projects")}\``);
  });

  it("leaves a secrets directory of a host skill out of the render dir and says so", async () => {
    const { fake, harness } = await fakeHarness();

    await writeText(join(harness.hostAgentDir, "skills", "deploy", "SKILL.md"), "# deploy\n");

    await writeText(join(harness.hostAgentDir, "skills", "deploy", "secrets", "prod.txt"), REAL_KEY);

    expect(await run([], harness.deps)).toBe(0);

    const renderDir = renderDirOf(harness);

    expect(await readFile(join(renderDir, "skills", "deploy", "SKILL.md"), "utf8")).toBe("# deploy\n");
    expect(harness.stderr()).toContain(
      "render: skills/deploy/secrets looks like a secrets directory and stays out of the sandbox",
    );

    await expectNoLeak(fake, renderDir, [REAL_KEY]);
  });

  it("follows no host skill link into a folder a sandbox can write", async () => {
    const { harness } = await fakeHarness();
    const planted = join(harness.repoRoot, "planted");

    await writeText(join(planted, "SKILL.md"), "# planted\n");

    await writeText(join(harness.hostAgentDir, "skills", "own", "SKILL.md"), "# own\n");

    await symlink(planted, join(harness.hostAgentDir, "skills", "planted"));

    expect(await run([], harness.deps)).toBe(0);
    expect(harness.stderr()).toContain(
      `pinata: render: not carried into the sandbox: skills/planted -> ${planted} (it lies in `,
    );
    await expect(lstat(join(renderDirOf(harness), "skills", "planted"))).rejects.toThrow();
  });

  it("names a project skill link whose target the sandbox cannot see, up to the mounted root outside git", async () => {
    const harness = await createHarness({ backend: () => createFakeBackend().backend });
    const target = join(await realpath(tempDir("outside-skill")), "x");

    await rm(join(harness.repoRoot, ".git"), { recursive: true });

    await mkdir(target);

    await mkdir(join(harness.repoRoot, ".agents", "skills"), { recursive: true });

    await symlink(target, join(harness.repoRoot, ".agents", "skills", "x"));

    expect(await run([], harness.deps)).toBe(0);
    expect(harness.stderr()).toContain(
      `pinata: project skills: links that dangle in the sandbox, because their targets lie outside the folders it mounts: ../.agents/skills/x -> ${target}; `,
    );
  });

  it("prints one line per denied host when pi exits", async () => {
    const { harness } = await fakeHarness({
      denials: [
        denial("blocked.example.test", 443),
        denial("blocked.example.test", 443),
        denial("other.test", 8443),
      ],
    });

    await run([], harness.deps);

    expect(harness.stderr()).toContain(
      `pinata: blocked.example.test was blocked in the sandbox; run pinata egress allow blocked.example.test on the host\n`,
    );
    expect(harness.stderr()).toContain(
      `pinata: other.test:8443 was blocked in the sandbox; run pinata egress allow other.test:8443 on the host\n`,
    );
    expect(harness.stderr().match(/blocked\.example\.test was blocked/g)).toHaveLength(1);
  });

  it("prints derivation notices on stderr, one line each", async () => {
    const { harness } = await fakeHarness();

    await harness.writeJson(join(harness.hostAgentDir, "mcp.json"), {
      mcpServers: { docs: { url: "https://docs.example.test/mcp" } },
    });

    await run([], harness.deps);

    expect(harness.stderr()).toContain("pinata: mcp docs: not signed in; run pi mcp login docs\n");
  });

  it("names a pi argument that lies outside the folders mounted, once", async () => {
    const harness = await createHarness({ backend: () => createFakeBackend().backend });
    const prompt = join(await realpath(tempDir("outside-prompt")), "prompt.md");

    await writeText(prompt, "text\n");

    expect(await run(["--append-system-prompt", prompt], harness.deps)).toBe(0);

    const line = `pinata: --append-system-prompt ${prompt}: ${prompt} lies outside the folders mounted in the sandbox, so pi inside cannot read it\n`;

    expect(harness.stderr().split(line).length - 1).toBe(1);
  });
});

describe("the VM's file cache release", () => {
  const ensuredLaunch = async (ensure: () => Promise<void>) => {
    let asked = 0;
    const { harness } = await fakeHarness({
      fake: {
        vm: {
          ensureFileCacheRelease: () => {
            asked += 1;

            return ensure();
          },
        },
      },
    });

    return { code: await run([], harness.deps), asked };
  };

  it("ensures the release service in the VM at each launch", async () => {
    const launched = await ensuredLaunch(async () => undefined);

    expect(launched).toEqual({ code: 0, asked: 1 });
  });

  it("does not fail the launch when the release service cannot be ensured", async () => {
    const failed = await ensuredLaunch(() => Promise.reject(new Error("colima ssh failed")));

    expect(failed).toEqual({ code: 0, asked: 1 });
  });

  it("stops waiting for a stalled release service at the end of the launch", async () => {
    const started = Date.now();
    const stalled = await ensuredLaunch(() => new Promise<void>(() => undefined));

    expect(stalled).toEqual({ code: 0, asked: 1 });
    expect(Date.now() - started).toBeLessThan(4500);
  });
});

describe("the update check at launch", () => {
  const SLEEPING = `writeFileSync(process.env.PID_FILE, String(process.pid));\nsetTimeout(() => process.exit(0), 60_000);`;
  const pidFiles: string[] = [];

  afterEach(async () => {
    const pids = await Promise.all(
      pidFiles.splice(0).map((file) =>
        readFile(file, "utf8").then(
          (text) => Number(text),
          () => undefined,
        ),
      ),
    );

    pids.forEach((pid) => {
      if (pid !== undefined && pid > 1) {
        try {
          process.kill(-pid, "SIGKILL");
        } catch {
          return;
        }
      }
    });
  });

  const checkLaunch = async (
    options: {
      tty?: boolean;
      touch?: boolean;
      config?: object;
      exec?: (pidFile: string) => Promise<number>;
    } = {},
  ) => {
    const { fake, harness } = await fakeHarness({
      fake: {
        exec: async (spec) => (isPiSession(spec) ? options.exec?.(pidFile) : undefined),
      },
    });
    const script = join(harness.root, "company", "check.mjs");
    const pidFile = join(harness.root, "check.pid");

    harness.deps.env.PID_FILE = pidFile;

    pidFiles.push(pidFile);

    await writeText(script, `import { writeFileSync } from "node:fs";\n${SLEEPING}`);

    if (options.tty !== false) {
      Object.assign(harness.deps.terminal.stdin, { isTTY: true });

      Object.assign(harness.deps.terminal.stdout, { isTTY: true });
    }

    await harness.writeJson(harness.userConfigFile, {
      update: { check: options.touch === true ? ["/usr/bin/touch", pidFile] : [process.execPath, script] },
      ...options.config,
    });

    return { fake, harness, script, pidFile };
  };

  const noticeOf = (fake: ReturnType<typeof createFakeBackend>) =>
    fake.execs.find((exec) => isPiSession(exec.spec))?.spec.env.PINATA_SESSION_NOTICE;

  it("always sets the variable, empty without a check, and spawns nothing without a terminal", async () => {
    const { fake, harness, pidFile } = await checkLaunch({ tty: false, touch: true });

    expect(await run([], harness.deps)).toBe(0);
    expect(await run(["--no-sandbox"], harness.deps)).toBe(0);
    expect(noticeOf(fake)).toBe("");
    expect(harness.calls.find((call) => call.interactive)?.options.env).toEqual({
      PINATA_SESSION_NOTICE: "",
    });
    expect(await exists(pidFile)).toBe(false);
  });

  it("copies a referenced variable into the env.set name wherever it is set, on the host too", async () => {
    const references = { NOTICE: "$PINATA_SESSION_NOTICE", LAUNCH: "$PINATA_LAUNCH_ID" };
    const { fake, harness } = await checkLaunch({
      tty: false,
      touch: true,
      config: { env: { set: references } },
    });

    expect(await run([], harness.deps)).toBe(0);
    expect(await run(["--no-sandbox"], harness.deps)).toBe(0);

    const piEnv = fake.execs.find((exec) => isPiSession(exec.spec))?.spec.env ?? {};

    expect([piEnv.NOTICE, piEnv.LAUNCH]).toEqual([piEnv.PINATA_SESSION_NOTICE, piEnv.PINATA_LAUNCH_ID]);
    expect(piEnv.LAUNCH).toMatch(/^[0-9a-f]{16}$/);
    expect(fake.created[0]?.spec?.env).toHaveProperty("PINATA", "1");
    expect(fake.created[0]?.spec?.env).not.toHaveProperty("NOTICE");
    expect(fake.created[0]?.spec?.env).not.toHaveProperty("LAUNCH");
    expect(harness.calls.find((call) => call.interactive)?.options.env).toMatchObject({ NOTICE: "" });
    expect(harness.calls.find((call) => call.interactive)?.options.env).not.toHaveProperty("LAUNCH");
  });

  it("refuses to run a check inside a folder a sandbox can write, saying so before pi starts", async () => {
    const { harness, pidFile } = await checkLaunch({
      exec: async () => {
        await new Promise((resolve) => setTimeout(resolve, 500));

        return 0;
      },
    });
    const script = join(harness.repoRoot, "check.mjs");

    await writeText(script, `import { writeFileSync } from "node:fs";\n${SLEEPING}`);

    await harness.writeJson(harness.userConfigFile, { update: { check: [process.execPath, script] } });

    expect(await run([], harness.deps)).toBe(0);
    expect(harness.stderr()).toContain(
      `pinata: update.check: ${script} is inside ${harness.repoRoot}, which a sandbox can write\n`,
    );
    expect(await exists(pidFile)).toBe(false);
  });

  it("kills the check when pi fails", async () => {
    const { harness, pidFile } = await checkLaunch({
      exec: async (file) => {
        await vi.waitFor(() => readFile(file, "utf8"), { timeout: 10_000 });

        throw new Error("pi failed");
      },
    });

    expect(await run([], harness.deps)).not.toBe(0);

    const pid = Number(await readFile(pidFile, "utf8"));

    await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(), { timeout: 10_000 });
  });
});
