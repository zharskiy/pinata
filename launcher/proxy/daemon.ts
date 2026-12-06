import { mkdir, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { rootCertificates } from "node:tls";
import { parseArgs } from "node:util";
import {
  errorMessage,
  isPlainObject,
  PRIVATE_DIR_MODE,
  PRIVATE_FILE_MODE,
  readTextOrUndefined,
} from "../../helpers/index.ts";
import {
  createProcessRunner,
  LauncherError,
  parseJsonObject,
  processMark,
  readJsonObject,
  stateLayout,
  writeJsonFile,
} from "../shared/index.ts";
import { createAccessLog } from "./access-log.ts";
import { helperProxyEnv, minimalEnv } from "./child-env.ts";
import { LISTEN_HOST } from "./client.ts";
import { createDialer } from "./dial.ts";
import {
  DAEMON_FAILURE_TAG,
  type DaemonInput,
  egressSettingsOf,
  type ProxyInput,
  type ProxyRecord,
} from "./files.ts";
import { endDaemonOn, watchIdle } from "./idle.ts";
import { janitorOf, startJanitor } from "./janitor.ts";
import { parentRouteFor } from "./parent.ts";
import { createProxyRuntime } from "./runtime.ts";
import { createSecretResolver } from "./secrets/index.ts";
import { startProxyServer } from "./server.ts";
import { openLauncherCa } from "./tls-ca.ts";

const IDLE_CHECKS = 2;

const IDLE_INTERVAL_MS = 30_000;

const parseDaemonArgs = () => {
  const { values } = parseArgs({
    options: {
      state: { type: "string" },
    },
  });

  if (values.state === undefined) {
    throw new LauncherError("--state <state dir> is required");
  }

  return { stateDir: values.state };
};

type DaemonArgs = ReturnType<typeof parseDaemonArgs>;

const readInput = async (): Promise<DaemonInput> => {
  const text = Buffer.concat((await process.stdin.toArray()) as Buffer[]).toString("utf8");
  const parsed = parseJsonObject(text);
  const input = parsed?.input;

  if (!isPlainObject(input) || typeof parsed?.inputHash !== "string") {
    throw new LauncherError("the proxy input on stdin is missing");
  }

  return {
    input: input as unknown as ProxyInput,
    inputHash: parsed.inputHash,
    janitor: janitorOf(parsed.janitor),
    idleMs: typeof parsed.idleMs === "number" && parsed.idleMs > 0 ? parsed.idleMs : undefined,
  };
};

const upstreamTrust = async (stateDir: string, extraCa: boolean) => {
  const extra = extraCa ? ((await readTextOrUndefined(stateLayout(stateDir).extraPem)) ?? "") : "";

  return extra.trim() === "" ? undefined : [...rootCertificates, extra];
};

const reportFailure = (error: unknown): never => {
  const hint = error instanceof LauncherError && error.hint !== undefined ? ` (${error.hint})` : "";

  process.stderr.write(`${new Date().toISOString()} ${DAEMON_FAILURE_TAG} ${errorMessage(error)}${hint}\n`);

  process.exit(1);
};

const run = async (args: DaemonArgs) => {
  const files = stateLayout(args.stateDir).proxy;
  const { input, inputHash, janitor, idleMs } = await readInput();
  const parentEnv = helperProxyEnv(input.parentEnv, input.parentAuth);
  const childEnv = { ...minimalEnv(process.env), ...parentEnv };
  const runner = createProcessRunner({ baseEnv: childEnv });
  const ca = await openLauncherCa({ stateDir: args.stateDir, runner });
  const envSecrets: ReadonlyMap<string, string> = new Map(Object.entries(input.envSecrets));
  const resolver = createSecretResolver({
    runner,
    home: homedir(),
    now: Date.now,
    piCommand: input.piCommand,
    stateDir: args.stateDir,
    hostAgentDir: input.hostAgentDir,
    envSecrets,
    childEnv,
    logFile: files.log,
  });
  const log = createAccessLog(files.accessLog, input.accessLogLimit);
  const server = await startProxyServer({
    listen: { host: LISTEN_HOST, port: 0 },
    token: input.token,
    runtime: createProxyRuntime({
      stateDir: args.stateDir,
      rules: input.rules,
      settings: egressSettingsOf(input),
    }),
    resolver,
    ca,
    log: log.write,
    dial: createDialer({ parent: parentRouteFor(parentEnv) }),
    upstreamCa: await upstreamTrust(args.stateDir, input.extraCa),
  });
  const record: ProxyRecord = { ...(await processMark()), port: server.port, inputHash };

  await writeJsonFile(files.record, record, { mode: PRIVATE_FILE_MODE });

  const removeRecord = async () => {
    const current = await readJsonObject(files.record);

    if (current?.pid === process.pid) {
      await rm(files.record, { force: true });
    }
  };

  const idle = watchIdle({
    stateDir: args.stateDir,
    intervalMs: idleMs ?? IDLE_INTERVAL_MS,
    emptyChecks: IDLE_CHECKS,
    onIdle: async () => {
      await resolver.close();

      await removeRecord();
    },
  });

  endDaemonOn({
    watch: idle,
    signals: process,
    close: async () => {
      await server.close();

      await log.close();
    },
    removeRecord,
    afterIdle: () => startJanitor(janitor),
    exit: (code) => process.exit(code),
  });
};

const startProxyDaemon = async () => {
  const args = await Promise.resolve().then(parseDaemonArgs).catch(reportFailure);
  const files = stateLayout(args.stateDir).proxy;

  await mkdir(files.directory, { recursive: true, mode: PRIVATE_DIR_MODE });

  await run(args).catch(reportFailure);
};

await startProxyDaemon();
