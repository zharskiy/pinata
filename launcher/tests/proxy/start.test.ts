import { type ChildProcess, type SpawnOptions, spawn } from "node:child_process";
import { EventEmitter, once } from "node:events";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { endLaunch, newLaunchId, withLaunchLock } from "../../launches/index.ts";
import { endDaemonOn, type IdleWatch, watchIdle } from "../../proxy/idle.ts";
import {
  ensureProxy,
  PROXY_LOG_LIMIT,
  type ProxyInput,
  proxyToken,
  readDenials,
  readProxy,
  stopProxy,
} from "../../proxy/index.ts";
import { janitorOf, startJanitor } from "../../proxy/janitor.ts";
import { createPreambleGate } from "../../proxy/preamble.ts";
import { bootTime, processMark, processStart, stateLayout } from "../../shared/index.ts";
import { deferred } from "../support/deferred.ts";
import { fileTempDir, writeJson } from "../support/temp-dir.ts";
import { openConnect, plainGet } from "./proxy-client.ts";

const REPO = "1".repeat(64);

const SECRET = "env-secret-value-0123456789";

const EGRESS_CHANGED =
  "the network allow and deny settings changed and now apply to every pi running in the sandbox";

const FAILING_DAEMON = [
  'console.error("2026-01-01T00:00:00.000Z pinata-proxy failed: broken input (fix the input)");',
  'console.error("2026-01-01T00:00:01.000Z pi mcp login: waiting for the browser");',
  "process.exit(1);",
].join(" ");

const state = { stateDir: "" };

const idlers: ChildProcess[] = [];

const files = () => stateLayout(state.stateDir).proxy;

const inputFor = async (overrides: Partial<ProxyInput> = {}): Promise<ProxyInput> => ({
  token: await proxyToken(state.stateDir),
  allow: ["registry.npmjs.org"],
  deny: [],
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
  const child = spawn(process.execPath, ["-e", "setInterval(() => undefined, 1000)"], { stdio: "ignore" });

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
    expect(Math.abs(first.proxy.boot - bootTime())).toBeLessThanOrEqual(1);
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
    const input = await inputFor({ deny: ["blocked.test"] });
    const { proxy } = await ensure(input);

    await expect(plainGet(proxy.port, "/healthz", "127.0.0.1", "f".repeat(64))).rejects.toThrow();
    expect(JSON.parse((await plainGet(proxy.port, "/healthz", "127.0.0.1", input.token)).body)).toEqual({
      ok: true,
      pid: proxy.pid,
    });

    const refused = await openConnect(proxy.port, "blocked.test:443", input.token);

    refused.socket.destroy();

    expect(refused.status).toBe(403);
    expect((await readDenials(state.stateDir, 0)).map((denial) => denial.host)).toEqual(["blocked.test"]);
  }, 20_000);

  it("keeps a proxy whose credentials changed while other launches live, with a notice, and replaces it after", async () => {
    const input = await inputFor();
    const first = await ensure(input);
    const changed = await inputFor({ piCommand: ["other-pi"] });
    const kept = await ensure(changed, true);

    expect(kept.proxy).toEqual(first.proxy);
    expect(kept.notices).toEqual([
      "the credential, parent proxy or CA settings changed; the pi sessions running in the sandbox keep the earlier ones until they all exit (egress allow and deny changes apply now)",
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

    const tightened = await ensure(await inputFor({ allow: ["kept.invalid"], deny: ["kept.invalid"] }), true);

    expect(tightened).toEqual({ proxy: first.proxy, notices: [EGRESS_CHANGED] });
    expect(await denied(first.proxy.port, input.token, "kept.invalid")).toBe("egress.deny");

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

  it("names a changed egress.json only when other sessions in the sandbox are live", async () => {
    const first = await ensure(await inputFor({ allow: ["a.invalid"] }));
    const unchanged = await ensure(await inputFor({ allow: ["a.invalid"] }), true);
    const changedAlone = await ensure(await inputFor({ allow: ["b.invalid"] }));
    const changedShared = await ensure(await inputFor({ allow: ["c.invalid"] }), true);

    expect(first.notices).toEqual([]);
    expect(unchanged.notices).toEqual([]);
    expect(changedAlone.notices).toEqual([]);
    expect(changedShared.notices).toEqual([EGRESS_CHANGED]);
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
        boot: bootTime(),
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
  it("starts the daemon in its proxy dir and names its own failure line in the error, not another writer's", async () => {
    const seen: Array<string | undefined> = [];
    const failing = ensureProxy({
      stateDir: state.stateDir,
      input: await inputFor(),
      env: process.env,
      othersLive: async () => false,
      spawn: (_command, _args, options) => {
        seen.push(String(options.cwd));

        return spawn(process.execPath, ["-e", FAILING_DAEMON], {
          ...options,
          stdio: ["pipe", "ignore", options.stdio?.[2] ?? "ignore"],
        } as SpawnOptions);
      },
    });

    await expect(failing).rejects.toThrow(
      "the pinata egress proxy did not become healthy: broken input (fix the input)",
    );
    expect(seen).toEqual([files().directory]);
  }, 20_000);

  it("retries a health check before it gives up on a live recorded proxy", async () => {
    const stranger = idle();

    await once(stranger, "spawn");

    const input = await inputFor();
    const answers = { count: 0 };
    const health = createServer((_request, response) => {
      answers.count += 1;

      if (answers.count === 1) {
        response.writeHead(503).end();

        return;
      }

      response
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ ok: true, pid: stranger.pid }));
    });

    const gate = createPreambleGate(input.token, (socket) => health.emit("connection", socket));

    await new Promise<void>((resolve) => gate.listen(0, "127.0.0.1", () => resolve()));

    await mkdir(files().directory, { recursive: true });

    await writeFile(
      files().record,
      JSON.stringify({
        pid: stranger.pid,
        boot: bootTime(),
        start: await processStart(stranger.pid ?? 0),
        port: (gate.address() as AddressInfo).port,
        inputHash: "old",
      }),
    );

    const kept = await ensure(input, true);

    gate.close();

    expect(kept.proxy.pid).toBe(stranger.pid);
    expect(answers.count).toBe(2);
    expect(isAlive(stranger)).toBe(true);

    await rm(files().record, { force: true });
  }, 20_000);

  it("keeps a live recorded proxy that fails its health check while other launches live, and fails the launch", async () => {
    const stranger = idle();

    await once(stranger, "spawn");

    const record = {
      pid: stranger.pid,
      boot: bootTime(),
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

const JANITOR = {
  command: "/usr/local/bin/node",
  args: ["/opt/pinata/launcher/cli/janitor.ts"],
  env: { PINATA_STATE_DIR: "/state", PI_CODING_AGENT_DIR: "/agent" },
};

const daemonEnd = (watch: IdleWatch) => {
  const signals = new EventEmitter();
  const calls = { janitor: 0, removed: 0, closed: 0, exits: [] as number[] };

  endDaemonOn({
    watch,
    signals,
    close: async () => {
      calls.closed += 1;
    },
    removeRecord: async () => {
      calls.removed += 1;
    },
    afterIdle: () => {
      calls.janitor += 1;
    },
    exit: (code) => {
      calls.exits.push(code);
    },
  });

  return { signals, calls };
};

const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

describe("the daemon's end", () => {
  it("starts the janitor once when the registry stays empty, and not again on a later signal", async () => {
    const idle = deferred();
    const watch = { idle: idle.promise, stop: vi.fn() };
    const { signals, calls } = daemonEnd(watch);

    idle.resolve();

    await settled();

    signals.emit("SIGTERM");

    await settled();

    expect(calls.janitor).toBe(1);
    expect(calls.exits[0]).toBe(0);
    expect(watch.stop).toHaveBeenCalled();
  });

  it.each(["SIGTERM", "SIGINT"])("starts no janitor on %s, which removes the record", async (signal) => {
    const watch = { idle: new Promise<void>(() => undefined), stop: vi.fn() };
    const { signals, calls } = daemonEnd(watch);

    signals.emit(signal);

    await settled();

    expect(calls).toEqual({ janitor: 0, removed: 1, closed: 1, exits: [0] });
    expect(watch.stop).toHaveBeenCalled();
  });

  it("still exits when the janitor cannot start", async () => {
    const signals = new EventEmitter();
    const exits: number[] = [];

    endDaemonOn({
      watch: { idle: Promise.resolve(), stop: () => undefined },
      signals,
      close: async () => undefined,
      removeRecord: async () => undefined,
      afterIdle: () => {
        throw new Error("spawn EMFILE");
      },
      exit: (code) => {
        exits.push(code);
      },
    });

    await settled();

    expect(exits).toEqual([0]);
  });

  it("starts the janitor once after two empty checks of the registry", async () => {
    const watch = watchIdle({
      stateDir: fileTempDir("idle-exit"),
      intervalMs: 10,
      emptyChecks: 2,
      onIdle: async () => undefined,
    });
    const { calls } = daemonEnd(watch);

    await watch.idle;

    await settled();

    expect(calls.janitor).toBe(1);
    expect(calls.removed).toBe(0);
  });
});

describe("the janitor command", () => {
  it("reads only a whole command from the daemon input", () => {
    expect(janitorOf(JANITOR)).toEqual(JANITOR);
    expect(janitorOf(undefined)).toBeUndefined();
    expect(janitorOf({ ...JANITOR, args: "janitor.ts" })).toBeUndefined();
    expect(janitorOf({ ...JANITOR, env: { PINATA_STATE_DIR: 1 } })).toBeUndefined();
  });

  it("runs detached, writes to the daemon's log and is not waited for", () => {
    const unref = vi.fn();
    const spawned: Array<{ command: string; args: string[]; options: SpawnOptions }> = [];

    startJanitor(JANITOR, (command, args, options) => {
      spawned.push({ command, args, options });

      return Object.assign(new EventEmitter(), { unref }) as unknown as ChildProcess;
    });

    startJanitor(undefined, () => {
      throw new Error("no janitor to start");
    });

    expect(spawned).toHaveLength(1);
    expect(spawned[0]).toMatchObject({
      command: JANITOR.command,
      args: JANITOR.args,
      options: { detached: true, stdio: ["ignore", 2, 2], env: expect.objectContaining(JANITOR.env) },
    });
    expect(unref).toHaveBeenCalled();
  });

  it("reaches the daemon on stdin with its input", async () => {
    const received = join(fileTempDir("janitor-input"), "stdin.json");
    const script = [
      "const chunks = [];",
      'process.stdin.on("data", (chunk) => chunks.push(chunk));',
      `process.stdin.on("end", () => { require("node:fs").writeFileSync(${JSON.stringify(received)}, Buffer.concat(chunks)); process.exit(1); });`,
    ].join(" ");
    const started = ensureProxy({
      stateDir: state.stateDir,
      input: await inputFor(),
      env: process.env,
      othersLive: async () => false,
      janitor: JANITOR,
      spawn: (_command, _args, options) =>
        spawn(process.execPath, ["-e", script], { ...options, stdio: ["pipe", "ignore", "ignore"] }),
    });

    await expect(started).rejects.toThrow("the pinata egress proxy did not become healthy");
    expect(JSON.parse(await readFile(received, "utf8")).janitor).toEqual(JANITOR);
  }, 20_000);
});
