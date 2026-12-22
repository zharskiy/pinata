import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { endLaunch, newLaunchId, withLaunchLock } from "../../launches/index.ts";
import { watchIdle } from "../../proxy/idle.ts";
import {
  ensureProxy,
  PROXY_LOG_LIMIT,
  type ProxyInput,
  proxyToken,
  readDenials,
  readProxy,
  stopProxy,
} from "../../proxy/index.ts";
import { processMark, processStart, stateLayout } from "../../shared/index.ts";
import { fileTempDir, writeJson } from "../support/temp-dir.ts";
import { openConnect, plainGet } from "./proxy-client.ts";

const REPO = "1".repeat(64);

const SECRET = "env-secret-value-0123456789";

const EGRESS_CHANGED = "the egress settings changed and now apply to every pi running in the sandbox";

const state = { stateDir: "" };

const idlers: ChildProcess[] = [];

const files = () => stateLayout(state.stateDir).proxy;

const inputFor = async (overrides: Partial<ProxyInput> = {}): Promise<ProxyInput> => ({
  token: await proxyToken(state.stateDir),
  allow: ["registry.npmjs.org"],
  privateHosts: [],
  rules: [],
  derivedHosts: [],
  hostMcp: [],
  envSecrets: { corp: SECRET },
  parentEnv: {},
  extraCa: false,
  piCommand: [],
  hostAgentDir: join(state.stateDir, "agent"),
  accessLogLimit: PROXY_LOG_LIMIT,
  ...overrides,
});

const ensure = async (input: ProxyInput, othersLive = false) =>
  ensureProxy({
    stateDir: state.stateDir,
    input,
    env: process.env,
    othersLive: async () => othersLive,
  });

const isAlive = (child: ChildProcess) => child.exitCode === null && child.signalCode === null;

const idle = () => {
  const child = spawn(process.execPath, ["-e", "setTimeout(() => process.exit(0), 60_000)"], {
    stdio: "ignore",
  });

  idlers.push(child);

  return child;
};

const filesUnder = async (dir: string): Promise<string[]> => {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const nested = await Promise.all(
    entries.map((entry) =>
      entry.isDirectory() ? filesUnder(join(dir, entry.name)) : Promise.resolve([join(dir, entry.name)]),
    ),
  );

  return nested.flat();
};

beforeAll(() => {
  state.stateDir = fileTempDir("start");
});

afterEach(async () => {
  await stopProxy(state.stateDir);

  idlers.splice(0).forEach((child) => {
    child.kill("SIGKILL");
  });
});

describe("ensureProxy", () => {
  it("starts one daemon for the install and reuses it while the input is the same", async () => {
    const input = await inputFor();
    const first = await ensure(input);
    const reused = await ensure(input);

    expect(first.proxy).toMatchObject({ pid: expect.any(Number), port: expect.any(Number) });
    expect(reused.proxy).toEqual(first.proxy);
    expect(await readProxy(state.stateDir)).toEqual(first.proxy);
    expect((await stat(files().record)).mode & 0o777).toBe(0o600);
    expect((await stat(files().token)).mode & 0o777).toBe(0o600);
  }, 20_000);

  it("takes env secrets on stdin and never writes them to the state dir", async () => {
    await ensure(await inputFor());

    const texts = await Promise.all(
      (await filesUnder(state.stateDir)).map((file) => readFile(file, "latin1")),
    );

    expect(texts.some((text) => text.includes(SECRET))).toBe(false);
  }, 20_000);

  it("answers health and denials only after the preamble of the install token", async () => {
    const input = await inputFor();
    const { proxy } = await ensure(input);

    await expect(plainGet(proxy.port, "/healthz", "127.0.0.1", "f".repeat(64))).rejects.toThrow();
    expect(JSON.parse((await plainGet(proxy.port, "/healthz", "127.0.0.1", input.token)).body)).toEqual({
      ok: true,
      pid: proxy.pid,
    });

    const refused = await openConnect(proxy.port, "elsewhere.test:443", input.token);

    refused.socket.destroy();

    expect((await readDenials(state.stateDir, 0)).map((denial) => denial.host)).toEqual(["elsewhere.test"]);
  }, 20_000);

  it("keeps a proxy whose credentials changed while other launches live, with a notice, and replaces it after", async () => {
    const input = await inputFor();
    const first = await ensure(input);
    const changed = await inputFor({ piCommand: ["other-pi"] });
    const kept = await ensure(changed, true);

    expect(kept.proxy).toEqual(first.proxy);
    expect(kept.notices).toEqual([
      "the credential, parent proxy or CA settings changed; the pi sessions running in the sandbox keep the earlier ones until they all exit (egress changes apply now)",
    ]);

    const replaced = await ensure(changed);

    expect(replaced.proxy.pid).not.toBe(first.proxy.pid);
    expect(changed.token).toBe(input.token);
    expect((await plainGet(replaced.proxy.port, "/healthz", "127.0.0.1", input.token)).status).toBe(200);
  }, 20_000);

  it("applies tightened and loosened egress settings to the running proxy without a restart or a notice", async () => {
    const denied = async (port: number, token: string, host: string) => {
      const since = Date.now();
      const reply = await openConnect(port, `${host}:443`, token);

      reply.socket.destroy();

      return (await readDenials(state.stateDir, since)).find((denial) => denial.host === host)?.rule;
    };
    const input = await inputFor({ allow: ["kept.invalid"] });
    const first = await ensure(input);

    expect(await denied(first.proxy.port, input.token, "kept.invalid")).toBeUndefined();
    expect(await denied(first.proxy.port, input.token, "added.invalid")).toBe("egress.allow");

    const tightened = await ensure(await inputFor({ allow: [] }), true);

    expect(tightened).toEqual({ proxy: first.proxy, notices: [EGRESS_CHANGED] });
    expect(await denied(first.proxy.port, input.token, "kept.invalid")).toBe("egress.allow");

    const loosened = await ensure(await inputFor({ allow: ["kept.invalid", "added.invalid"] }), true);

    expect(loosened).toEqual({ proxy: first.proxy, notices: [EGRESS_CHANGED] });
    expect(await denied(first.proxy.port, input.token, "kept.invalid")).toBeUndefined();
    expect(await denied(first.proxy.port, input.token, "added.invalid")).toBeUndefined();
  }, 20_000);

  it("publishes host MCP routes through egress.json without restarting the proxy", async () => {
    const first = await ensure(await inputFor());
    const route = {
      name: "ide",
      host: "ide.mcp.pinata.internal",
      path: "/mcp",
      target: { host: "localhost", port: 1 },
    };
    const routed = await ensure(await inputFor({ hostMcp: [route] }));

    expect(routed.proxy).toEqual(first.proxy);
    expect(JSON.parse(await readFile(files().egress, "utf8")).hostMcp).toEqual([route]);
  }, 20_000);

  it("writes egress.json in a shape a proxy daemon started before the upgrade still accepts", async () => {
    await ensure(await inputFor({ allow: ["kept.invalid"], privateHosts: ["git.invalid"] }));

    expect(JSON.parse(await readFile(files().egress, "utf8"))).toEqual({
      allow: ["kept.invalid"],
      deny: [],
      privateHosts: ["git.invalid"],
      derivedHosts: [],
      hostMcp: [],
    });
  }, 20_000);

  it("restarts when the extra CA file changed", async () => {
    const extraPem = stateLayout(state.stateDir).extraPem;

    await mkdir(join(extraPem, ".."), { recursive: true });

    await writeFile(extraPem, "first\n");

    const first = await ensure(await inputFor({ extraCa: true }));

    await writeFile(extraPem, "second\n");

    const kept = await ensure(await inputFor({ extraCa: true }), true);
    const replaced = await ensure(await inputFor({ extraCa: true }));

    expect(kept.notices).toHaveLength(1);
    expect(replaced.proxy.pid).not.toBe(first.proxy.pid);
  }, 20_000);

  it("restarts when only an env secret value changed", async () => {
    const first = await ensure(await inputFor());
    const rotated = await ensure(await inputFor({ envSecrets: { corp: "rotated-value" } }));

    expect(rotated.proxy.pid).not.toBe(first.proxy.pid);
  }, 20_000);

  it("never kills a live process that only reuses the recorded pid, and starts a fresh proxy", async () => {
    const stranger = idle();

    await once(stranger, "spawn");

    await mkdir(files().directory, { recursive: true });

    await writeFile(
      files().record,
      JSON.stringify({
        pid: stranger.pid,
        start: "Thu-Jan-1-00:00:00-1970",
        port: 9,
        inputHash: "old",
      }),
    );

    const started = await ensure(await inputFor());

    expect(started.proxy.pid).not.toBe(stranger.pid);
    expect(isAlive(stranger)).toBe(true);
  }, 20_000);
});

describe("ensureProxy start and health", () => {
  it("keeps a live recorded proxy that fails its health check while other launches live, and fails the launch", async () => {
    const stranger = idle();

    await once(stranger, "spawn");

    const record = {
      pid: stranger.pid,
      start: await processStart(stranger.pid ?? 0),
      port: 9,
      inputHash: "old",
    };

    await mkdir(files().directory, { recursive: true });

    await writeFile(files().record, JSON.stringify(record));

    await expect(ensure(await inputFor(), true)).rejects.toThrow(
      `the pinata egress proxy (pid ${stranger.pid}) does not answer, and other pi sessions use it, so it was kept`,
    );
    expect(isAlive(stranger)).toBe(true);
    expect(JSON.parse(await readFile(files().record, "utf8"))).toEqual(record);

    await rm(files().record, { force: true });
  }, 20_000);
});

describe("stopProxy", () => {
  it("stops the daemon and removes its record", async () => {
    const { proxy } = await ensure(await inputFor());

    expect(await stopProxy(state.stateDir)).toBe(true);
    expect(await readProxy(state.stateDir)).toBeUndefined();
    expect(await stat(files().record).catch(() => undefined)).toBeUndefined();
    expect(() => process.kill(proxy.pid, "SIGCONT")).toThrow();
    expect(await stopProxy(state.stateDir)).toBe(false);
  }, 20_000);
});

describe("watchIdle", () => {
  it("waits for the launch lock, so a launch recorded while it is held keeps the proxy up", async () => {
    const outcome = { idle: false };
    const launch = {
      launchId: newLaunchId(),
      ...(await processMark()),
      repoHash: REPO,
      startedAt: 1,
    };
    const held: { watch?: ReturnType<typeof watchIdle> } = {};

    await withLaunchLock(state.stateDir, async () => {
      held.watch = watchIdle({
        stateDir: state.stateDir,
        intervalMs: 100,
        emptyChecks: 1,
        onIdle: async () => {
          outcome.idle = true;
        },
      });

      await new Promise((resolve) => setTimeout(resolve, 150));

      await writeJson(join(stateLayout(state.stateDir).launches, `${launch.launchId}.json`), launch);
    });

    await new Promise((resolve) => setTimeout(resolve, 350));

    expect(outcome.idle).toBe(false);

    await endLaunch(state.stateDir, launch.launchId);

    await held.watch?.idle;

    expect(outcome.idle).toBe(true);
  });
});
