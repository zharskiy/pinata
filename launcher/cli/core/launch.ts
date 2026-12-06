import { launchSettings, noticeSettings } from "../../../common/sandbox-contract/index.ts";
import { onSignals, signalExitCode } from "../../../helpers/index.ts";
import {
  CHANGELOG_SEEN,
  guestPathOf,
  type SandboxConfig,
  type WriteBackTable,
  writeBackTableOf,
} from "../../config/index.ts";
import {
  buildContainerSpec,
  checkContainerMounts,
  configVolumes,
  forwardedEnv,
  forwardedNames,
  type LauncherContainerSpec,
  runPi,
  seedVolumes,
  startLaunchContainer,
  volumeSeeds,
} from "../../container/index.ts";
import { GUEST_PROXY_HOST, GUEST_PROXY_PORT } from "../../engine/index.ts";
import { type HostPi, readHostPiFiles } from "../../hostpi/index.ts";
import { ensureSandboxImage, type SandboxImage } from "../../image/index.ts";
import type { Launch } from "../../launches/index.ts";
import {
  installPackages,
  isPiOffline,
  type PackageChanges,
  renderAgentDir,
  type SandboxStatusInput,
  syncVolumeFiles,
} from "../../provision/index.ts";
import { type DenialRecord, preambleText } from "../../proxy/index.ts";
import { settleAll, stateLayout } from "../../shared/index.ts";
import type { VmWatch } from "../../vm/index.ts";
import {
  confirmBinds,
  type HostBind,
  type HostSessions,
  hostBinds,
  hostLinkGuard,
  hostVolumeSources,
  type VolumeSource,
} from "../../workspace/index.ts";
import type { Backend } from "./backend.ts";
import { busyLaunches } from "./busy.ts";
import { hostClipboard } from "./clipboard.ts";
import { checkHostRoot, type LaunchContext, openContext } from "./context.ts";
import { type CliDeps, hostAgentDirOf, warnFailure, writeLine, writeNotices } from "./deps.ts";
import { type HostSide, type PreparedHost, prepareHostSide } from "./derive.ts";
import { startServices, withGroundLock } from "./ground.ts";
import { NO_SANDBOX, requireJobPi, runHostPi } from "./host-pi.ts";
import {
  hostSessionsOf,
  noticeHostSessions,
  probeSessionsShare,
  readyHostSessions,
} from "./host-sessions.ts";
import { hostPathNotices, projectSkillLinkNotices, proxyDetail } from "./launch-notices.ts";
import { beginLaunch, finishLaunch } from "./launches.ts";
import { signInMcpServers } from "./mcp-sign-in.ts";
import { writeOnce } from "./notices.ts";
import { maxFilesNotice } from "./open-files.ts";
import { runSetup, withAgentLock, withPrepareLock } from "./prepare.ts";
import { type ProgressOutput, progressOutputOf } from "./progress-line.ts";
import { openSandboxProxy, reportDenials, type SandboxProxy, sandboxDenials } from "./sandbox-proxy.ts";
import { sweepOrphans } from "./sweep.ts";
import { startUpdateCheck, type UpdateCheck } from "./update-check.ts";
import {
  assertMemoryFitsVm,
  assertVmFitsHost,
  bindGuardOf,
  prepareVmShares,
  reconcileVm,
  startVm,
  trustVm,
  vmTargetOf,
} from "./vm.ts";

interface PreparedContainer {
  containerId: string;
  spec: LauncherContainerSpec;
  image: SandboxImage;
}

interface ForwardedEnv {
  env: Record<string, string>;
  notices: string[];
}

export interface Sandbox extends PreparedContainer {
  backend: Backend;
  host: HostSide;
  proxy: SandboxProxy;
  launch: Launch;
  forwarded: ForwardedEnv;
}

export type Stage = "vm" | "shares" | "host" | "proxy" | "image" | "container" | "sync";

export type StageOutcome = { ok: true; detail?: string } | { ok: false; error: unknown };

type StageReport = (stage: Stage, outcome: StageOutcome) => void;

type Progress = (line: string) => void;

interface SandboxOptions {
  report?: StageReport;
  progress?: Progress;
  mode: "launch" | "probe";
  denials?: (records: DenialRecord[]) => void;
  piArgs?: string[];
}

type Staged = <T>(stage: Stage, action: () => Promise<T>, detail?: (value: T) => string) => Promise<T>;

interface SandboxInput {
  deps: CliDeps;
  context: LaunchContext;
  backend: Backend;
  launch: Launch;
  sessions: HostSessions;
  cancelled: AbortSignal;
  staged: Staged;
  progress: Progress;
  output: ProgressOutput;
  allowlist: WriteBackTable;
  binds: HostBind[];
  volumeSources: VolumeSource[];
  probe: boolean;
  forwarded: ForwardedEnv;
  piArgs: string[];
  holdInterrupt: <T>(run: () => Promise<T>) => Promise<T>;
}

interface PreparedInput extends SandboxInput {
  prepared: PreparedHost;
  othersLive: () => Promise<boolean>;
}

const PREPARING = "preparing the sandbox, one time";

const STOPPING = "pinata: stopping; a step that cannot be interrupted finishes first";

const SKIPPING_WAITS =
  "pinata: the cleanup will not wait for other pinata commands; another Ctrl-C ends it within 15 s";

const STOPPING_NOW =
  "pinata: stopping now and cleaning up for at most 15 s; the next start removes anything left";

const PREPARATION_SIGNALS: NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP"];

const CLEANUP_DEADLINE_MS = 15_000;

const stagedWith =
  (report: StageReport): Staged =>
  async (stage, action, detail) => {
    try {
      const value = await action();

      report(stage, { ok: true, detail: detail?.(value) });

      return value;
    } catch (error) {
      report(stage, { ok: false, error });

      throw error;
    }
  };

const handled = <T>(pending: Promise<T>) => {
  pending.catch(() => undefined);

  return pending;
};

const prepareHost = async (
  deps: CliDeps,
  context: LaunchContext,
  backend: Backend,
  parts: {
    deriving: Promise<PreparedHost>;
    sessions: HostSessions;
    signIn: boolean;
    holdInterrupt: SandboxInput["holdInterrupt"];
  },
) => {
  const [prepared] = await settleAll([parts.deriving, sweepOrphans(deps, backend)]);

  writeNotices(deps, prepared.notices);

  noticeHostSessions(deps, parts.sessions);

  if (parts.signIn) {
    await parts.holdInterrupt(() => signInMcpServers(deps, context, prepared.host));
  }

  return prepared;
};

const prepareImage = (
  deps: CliDeps,
  context: LaunchContext,
  backend: Backend,
  parts: { host: HostSide; output: ProgressOutput; cancelled: AbortSignal },
): Promise<SandboxImage> =>
  ensureSandboxImage({
    backend,
    config: context.effective.config,
    stateDir: context.stateDir,
    env: deps.env,
    trustPem: parts.host.trust.extraPemPath,
    proxyCaPem: parts.host.trust.caCertPath,
    piVersion: parts.host.pi.version,
    preparing: () => parts.output.line(PREPARING),
    waiting: () => parts.output.line("pinata: waiting for the image build in another session"),
    progress: (step) => parts.output.status(`pinata: build: ${step}`),
    signal: parts.cancelled,
  }).finally(parts.output.settle);

const sandboxRoute = async (input: PreparedInput, proxy: SandboxProxy, imageId: string) => {
  const lock = { stateDir: input.context.stateDir, signal: input.cancelled, progress: input.progress };
  const name = await withGroundLock(lock, () =>
    input.backend.prepareRelay({
      hostPort: proxy.proxy.port,
      imageId,
      preamble: preambleText(proxy.token),
    }),
  );

  return {
    url: `http://${GUEST_PROXY_HOST}:${GUEST_PROXY_PORT}`,
    network: { kind: "internal" as const, name },
  };
};

interface VolumeSync {
  containerId: string;
  hostAgentDir: string;
  writeBack: boolean;
  allowlist: WriteBackTable;
  seenChangelog?: string;
  refreshPackages?: boolean;
  othersLive?: () => Promise<boolean>;
}

const syncVolume = async (deps: CliDeps, context: LaunchContext, backend: Backend, sync: VolumeSync) => {
  const { changes, notices, packages } = await syncVolumeFiles({
    backend,
    stateDir: context.stateDir,
    workspaceRoot: context.mountedRoot,
    hostHome: deps.home,
    ...sync,
  });

  writeNotices(deps, [...changes, ...notices]);

  return packages;
};

const seenChangelogOf = (context: LaunchContext, pi: HostPi) =>
  context.effective.config.update.check === undefined ? undefined : pi.version;

const syncAgentFiles = (input: PreparedInput, containerId: string) =>
  syncVolume(input.deps, input.context, input.backend, {
    containerId,
    hostAgentDir: input.prepared.host.hostAgentDir,
    writeBack: !input.probe,
    allowlist: input.allowlist,
    seenChangelog: seenChangelogOf(input.context, input.prepared.host.pi),
    refreshPackages: true,
    othersLive: input.othersLive,
  });

const agentLockOf = (input: PreparedInput) => ({
  stateDir: input.context.stateDir,
  signal: input.cancelled,
  progress: input.progress,
});

const installAgentPackages = async (
  input: PreparedInput,
  container: PreparedContainer,
  packages: PackageChanges | undefined,
) => {
  if (input.probe) {
    return;
  }

  const env = input.forwarded.env;
  const notices = await installPackages({
    backend: input.backend,
    containerId: container.containerId,
    env,
    packages,
    failedPath: stateLayout(input.context.stateDir).sync.installFailed,
    offline: isPiOffline({ ...container.spec.env, ...env }, input.piArgs),
    announce: (notice) => writeNotices(input.deps, [notice]),
  });

  writeNotices(input.deps, notices);
};

const prepareAgentFolder = (input: PreparedInput, container: PreparedContainer) =>
  withAgentLock(agentLockOf(input), async () => {
    const packages = await syncAgentFiles(input, container.containerId);

    await installAgentPackages(input, container, packages);
  });

const statusInput = (config: SandboxConfig): SandboxStatusInput => {
  const { pids, openFiles, shmMiB } = config.resources;

  return {
    resources: { pids, openFiles, shmMiB },
    volumes: configVolumes(config).map((volume) => volume.target),
    binds: config.mounts.binds.map((entry) => guestPathOf(entry.target)),
    setup: config.setup,
    services: config.services.map((service) => ({
      name: service.name,
      command: service.command,
      ready: service.ready?.command,
      ports: service.ports ?? [],
    })),
  };
};

const prepareFiles = async (input: PreparedInput) => {
  const { deps, context, backend, launch, sessions } = input;
  const { host } = input.prepared;
  const reach = { home: deps.home, env: deps.env, stateDir: context.stateDir };
  const guard = await hostLinkGuard(reach, context.mountedRoot);
  const [render] = await settleAll([
    renderAgentDir({
      stateDir: context.stateDir,
      hostAgentDir: host.hostAgentDir,
      hostHome: deps.home,
      derived: host.derived,
      status: statusInput(context.effective.config),
      guard,
    }),
    readyHostSessions(deps, context, backend, { sessions, launchId: launch.launchId }),
  ]);

  return { render };
};

type PreparedFiles = Awaited<ReturnType<typeof prepareFiles>>;

type Route = Awaited<ReturnType<typeof sandboxRoute>>;

const prepareServices = (input: PreparedInput, image: SandboxImage) => {
  const { context } = input;

  if (input.probe) {
    return Promise.resolve();
  }

  return startServices({
    backend: input.backend,
    stateDir: context.stateDir,
    launchId: input.launch.launchId,
    services: context.effective.config.services,
    image: image.id,
    report: input.progress,
    signal: input.cancelled,
  });
};

const servicePortsOf = (input: PreparedInput) =>
  input.probe ? [] : input.context.effective.config.services.flatMap((service) => service.ports ?? []);

const guestBindsOf = (binds: HostBind[]) =>
  binds.map((entry) => ({ source: entry.source, target: guestPathOf(entry.target) }));

const prepareContainer = async (
  input: PreparedInput,
  parts: {
    image: SandboxImage;
    files: PreparedFiles;
    route: Route;
  },
): Promise<PreparedContainer> => {
  const { deps, context, backend, launch, sessions, cancelled } = input;
  const { image, route } = parts;
  const { render } = parts.files;

  await writeOnce(deps, context.stateDir, render.notices);

  cancelled.throwIfAborted();

  const built = buildContainerSpec({
    workspace: context.workspace,
    config: context.effective.config,
    image,
    stateDir: context.stateDir,
    launchId: launch.launchId,
    workspaceRoot: context.mountedRoot,
    proxy: route,
    servicePorts: servicePortsOf(input),
    renderDir: render.renderDir,
    hostSessions: sessions,
    binds: guestBindsOf(input.binds),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });

  confirmBinds(input.binds);

  const { id, spec } = await withAgentLock(agentLockOf(input), () =>
    startLaunchContainer({
      backend,
      spec: built,
      afterCreate: (created) => probeSessionsShare(backend, created, sessions),
    }),
  );

  writeNotices(deps, await hostPathNotices(input.piArgs, context.workspace.cwd, spec.mounts));

  const { cwd, isGitRepo, repoRoot } = context.workspace;
  const skillLinks = await projectSkillLinkNotices(
    cwd,
    isGitRepo ? repoRoot : context.mountedRoot,
    spec.mounts,
  );

  await writeOnce(deps, context.stateDir, skillLinks);

  return { containerId: id, spec, image };
};

const forwardedOf = (deps: CliDeps, context: LaunchContext): ForwardedEnv => {
  const notices: string[] = [];
  const env = forwardedEnv(forwardedNames(context.effective.config.env), deps.env, (notice) => {
    notices.push(notice);
  });

  return { env, notices };
};

const setupContainer = (input: PreparedInput, containerId: string) => {
  const { deps, context, backend, launch, cancelled, progress } = input;

  if (input.probe) {
    return Promise.resolve();
  }

  return runSetup({
    backend,
    containerId,
    commands: context.effective.config.setup,
    env: { ...input.forwarded.env, ...launchSettings(launch.launchId) },
    workdir: context.workspace.repoRoot,
    stdout: deps.stdout,
    stderr: deps.stderr,
    signal: cancelled,
    progress,
  });
};

const seedContainerVolumes = (input: PreparedInput, containerId: string) => {
  const { context } = input;

  return seedVolumes({
    backend: input.backend,
    containerId,
    stateDir: context.stateDir,
    seeds: volumeSeeds(context.effective.config, context.stateDir, input.volumeSources),
    platform: input.deps.platform,
    signal: input.cancelled,
    progress: input.progress,
  });
};

const prepareSandbox = async (input: PreparedInput) => {
  const { deps, context, backend, launch, cancelled, staged, progress } = input;
  const { host } = input.prepared;
  const pending = [
    openSandboxProxy(deps, context, host, { launch, progress, signal: cancelled }),
    prepareImage(deps, context, backend, { host, output: input.output, cancelled }),
  ] as const;
  const files = handled(prepareFiles(input));

  await Promise.allSettled([...pending, files]);

  const [proxy, image] = await settleAll([
    staged("proxy", () => pending[0], proxyDetail),
    staged(
      "image",
      () => pending[1],
      (ready) => `${ready.reference} ${ready.digest}`,
    ),
  ]);

  cancelled.throwIfAborted();

  const prepared = await withPrepareLock(
    { stateDir: context.stateDir, repoHash: context.repoHash, signal: cancelled, progress },
    async () => {
      const container = await staged("container", async () => {
        const [settled, route] = await settleAll([files, sandboxRoute(input, proxy, image.id)]);

        await prepareServices(input, image);

        return prepareContainer(input, { image, files: settled, route });
      });

      cancelled.throwIfAborted();

      await seedContainerVolumes(input, container.containerId);

      cancelled.throwIfAborted();

      await setupContainer(input, container.containerId);

      return container;
    },
  );

  cancelled.throwIfAborted();

  await staged("sync", () => prepareAgentFolder(input, prepared)).catch((error: unknown) => {
    warnFailure(deps, "the agent settings were not synced", error);
  });

  return { prepared, proxy };
};

const signalControl = (deps: CliDeps) => {
  const first = new AbortController();
  const second = new AbortController();
  const state: {
    stop: () => void;
    say: Progress;
    deadline?: NodeJS.Timeout;
    waits?: AbortController;
    interruptHeld?: boolean;
  } = {
    stop: () => undefined,
    say: () => undefined,
  };
  const exit = deps.exit ?? ((code: number) => process.exit(code));
  const code = () => signalExitCode((second.signal.aborted ? second : first).signal.reason as NodeJS.Signals);

  const received = (name: NodeJS.Signals) => {
    if (name === "SIGINT" && state.interruptHeld && !first.signal.aborted) {
      return;
    }

    state.waits?.abort(name);

    if (!first.signal.aborted) {
      first.abort(name);

      state.say(state.waits === undefined ? STOPPING : SKIPPING_WAITS);

      return;
    }

    state.stop();

    second.abort(name);

    state.say(STOPPING_NOW);

    state.deadline = setTimeout(() => exit(code()), CLEANUP_DEADLINE_MS);
  };

  const listen = () => {
    state.stop();

    if (!second.signal.aborted) {
      state.stop = onSignals(deps.signals ?? process, PREPARATION_SIGNALS, received);
    }
  };

  const ending = () => {
    state.waits = new AbortController();

    listen();

    return AbortSignal.any([state.waits.signal, second.signal]);
  };

  const start = (say: Progress) => {
    state.say = say;

    listen();
  };

  const finish = () => {
    state.stop();

    clearTimeout(state.deadline);
  };

  const holdInterrupt = async <T>(run: () => Promise<T>) => {
    state.interruptHeld = true;

    try {
      return await run();
    } finally {
      state.interruptHeld = false;
    }
  };

  return {
    first: first.signal,
    second: second.signal,
    code,
    start,
    ending,
    stop: () => state.stop(),
    finish,
    holdInterrupt,
  };
};

const untilAborted = (signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) {
      resolve();

      return;
    }

    signal.addEventListener("abort", () => resolve(), { once: true });
  });

const prepareVm = async (input: SandboxInput) => {
  const { deps, context, backend, sessions, launch, staged, progress } = input;

  const size = vmTargetOf(context.effective.config.vm);

  assertVmFitsHost(deps, size);

  assertMemoryFitsVm(deps, context.effective.config);

  const planShares = () => prepareVmShares(deps, context.effective.config.workspaceRoot, input.binds);

  if (input.probe) {
    await staged("vm", async () => startVm(backend, sessions, progress, { plan: await planShares(), size }));

    return;
  }

  const plan = await planShares();

  await staged("vm", () => startVm(backend, sessions, progress, { plan, size }));

  await staged("shares", () =>
    reconcileVm(deps, context, backend, { sessions, launchId: launch.launchId, plan, binds: input.binds }),
  );
};

const prepareAll = async (input: SandboxInput, deriving: Promise<PreparedHost>) => {
  const { deps, context, backend, sessions, cancelled, staged } = input;

  try {
    await prepareVm(input);
  } catch (error) {
    await deriving.catch(() => undefined);

    throw error;
  }

  cancelled.throwIfAborted();

  const prepared = await staged("host", () =>
    prepareHost(deps, context, backend, {
      deriving,
      sessions,
      signIn: !input.probe,
      holdInterrupt: input.holdInterrupt,
    }),
  );

  await trustVm(deps, context, backend, {
    extraPemPath: prepared.host.trust.extraPemPath,
    launchId: input.launch.launchId,
  });

  cancelled.throwIfAborted();

  return {
    host: prepared.host,
    ...(await prepareSandbox({
      ...input,
      prepared,
      othersLive: async () => (await busyLaunches(context.stateDir, input.launch.launchId)) > 0,
    })),
  };
};

const sandboxSession = async (
  deps: CliDeps,
  context: LaunchContext,
  backend: Backend,
  pi: HostPi,
  use: (sandbox: Sandbox) => Promise<number>,
  signals: ReturnType<typeof signalControl>,
  {
    report = () => undefined,
    progress: given,
    mode,
    denials = reportDenials(deps),
    piArgs = [],
  }: SandboxOptions,
) => {
  const probe = mode === "probe";
  const files = await readHostPiFiles(hostAgentDirOf(deps));
  const sessions = hostSessionsOf(deps, context, files.settings);
  const guard = bindGuardOf(deps, context, sessions);
  const binds = probe ? [] : hostBinds(context.effective.config.mounts.binds, guard);
  const volumeSources = probe ? [] : hostVolumeSources(context.effective.config.mounts.volumes, guard);
  const forwarded = forwardedOf(deps, context);

  try {
    checkContainerMounts({
      config: context.effective.config,
      stateDir: context.stateDir,
      workspaceRoot: context.mountedRoot,
      renderDir: stateLayout(context.stateDir).render,
      hostSessions: sessions,
      binds: guestBindsOf(binds),
    });
  } catch (error) {
    report("container", { ok: false, error });

    throw error;
  }

  const staged = stagedWith(report);
  const output =
    given === undefined ? progressOutputOf(deps) : { line: given, status: given, settle: () => undefined };
  const progress = output.line;
  const say = given === undefined ? progress : (line: string) => writeLine(deps.stderr, line);

  signals.start(say);

  const cancelled = signals.first;
  const launch = await beginLaunch(deps, context, progress, cancelled).catch((error: unknown) => {
    signals.finish();

    if (cancelled.aborted) {
      return undefined;
    }

    throw error;
  });

  if (launch === undefined) {
    return signals.code();
  }

  const ended: {
    unwinding?: Promise<unknown>;
    proxy?: SandboxProxy;
    sync?: VolumeSync;
    watch?: VmWatch;
  } = {};

  try {
    if (cancelled.aborted) {
      return signals.code();
    }

    const deriving = handled(prepareHostSide(deps, context, files, pi));
    const allowlist = writeBackTableOf(context.effective.config.writeBack);
    const preparation = prepareAll(
      {
        deps,
        context,
        backend,
        launch,
        sessions,
        cancelled,
        staged,
        progress,
        output,
        allowlist,
        binds,
        volumeSources,
        probe,
        forwarded,
        piArgs,
        holdInterrupt: signals.holdInterrupt,
      },
      deriving,
    );
    const outcome = await Promise.race([
      preparation.then(
        (ready) => ({ ready }),
        (error: unknown) => (cancelled.aborted ? { stopped: true } : Promise.reject(error)),
      ),
      untilAborted(cancelled).then(() => ({ stopped: true })),
    ]);

    if ("stopped" in outcome) {
      ended.unwinding = preparation.catch(() => undefined);

      return signals.code();
    }

    signals.stop();

    const { prepared, proxy, host } = outcome.ready;

    ended.proxy = proxy;
    ended.sync = {
      containerId: prepared.containerId,
      hostAgentDir: host.hostAgentDir,
      writeBack: !probe,
      allowlist,
      seenChangelog: seenChangelogOf(context, host.pi),
    };
    ended.watch =
      !probe && context.effective.config.vm.releaseFileCache ? backend.vm.watchFileCache?.() : undefined;

    return await use({ ...prepared, backend, host, proxy, launch, forwarded });
  } finally {
    const waits = signals.ending();

    try {
      await ended.watch?.stop();

      await Promise.race([ended.unwinding, untilAborted(signals.second)]);

      if (ended.proxy !== undefined) {
        denials(await sandboxDenials(deps, context, launch.startedAt));
      }

      const sync = ended.sync;

      if (sync?.writeBack === true) {
        const lock = { stateDir: context.stateDir, signal: waits, progress };

        await withAgentLock(lock, () => syncVolume(deps, context, backend, sync)).catch((error: unknown) => {
          warnFailure(deps, "settings were not written back", error);
        });
      }

      await finishLaunch(deps, context, backend, { launch, sessions, signal: waits });
    } finally {
      signals.finish();
    }
  }
};

export const withSandbox = (
  deps: CliDeps,
  context: LaunchContext,
  backend: Backend,
  pi: HostPi,
  use: (sandbox: Sandbox) => Promise<number>,
  options: SandboxOptions,
) => {
  const signals = signalControl(deps);

  return sandboxSession(deps, context, backend, pi, use, signals, options).then(
    (code) => (signals.second.aborted ? signals.code() : code),
    (error: unknown) => (signals.second.aborted ? signals.code() : Promise.reject(error)),
  );
};

const startPi = (
  deps: CliDeps,
  context: LaunchContext,
  sandbox: Sandbox,
  piArgs: string[],
  check: UpdateCheck,
  failure: string | undefined,
) => {
  const seen =
    writeBackTableOf(context.effective.config.writeBack)[CHANGELOG_SEEN.file]?.[CHANGELOG_SEEN.key] !==
    undefined;

  writeNotices(
    deps,
    failure === undefined ? sandbox.forwarded.notices : [...sandbox.forwarded.notices, failure],
  );

  return runPi({
    backend: sandbox.backend,
    containerId: sandbox.containerId,
    piArgs,
    env: { ...sandbox.forwarded.env, ...noticeSettings(check.notice(seen)) },
    launchId: sandbox.launch.launchId,
    workspace: context.workspace,
    terminal: deps.terminal,
    signals: deps.signals,
    clipboard: hostClipboard(deps, context, sandbox.spec.mounts),
  });
};

const endCheck = async (deps: CliDeps, check: UpdateCheck, shown: string | undefined) => {
  const failure = check.failure();

  check.stop();

  if (shown === undefined && failure !== undefined) {
    writeNotices(deps, [failure]);
  }

  await check.done();
};

export const launch = async (args: string[], deps: CliDeps) => {
  const pi = await requireJobPi(deps);
  const piArgs = args.filter((arg) => arg !== NO_SANDBOX);

  if (piArgs.length !== args.length) {
    const { context } = await openContext(deps, "host");

    checkHostRoot(deps, context);

    const check = await startUpdateCheck(deps, context, pi, { sandboxed: false });
    const shown = check.failure();

    try {
      writeNotices(
        deps,
        [shown].filter((line) => line !== undefined),
      );

      return await runHostPi(deps, context, pi, piArgs, noticeSettings(check.notice(true)));
    } finally {
      await endCheck(deps, check, shown);
    }
  }

  const { context, backend } = await openContext(deps, "sandbox");
  const check = await startUpdateCheck(deps, context, pi, { sandboxed: true });
  let shown: string | undefined;

  try {
    await writeOnce(deps, context.stateDir, await maxFilesNotice(deps));

    return await withSandbox(
      deps,
      context,
      backend,
      pi,
      (sandbox) => {
        shown = check.failure();

        return startPi(deps, context, sandbox, piArgs, check, shown);
      },
      { mode: "launch", piArgs },
    );
  } finally {
    await endCheck(deps, check, shown);
  }
};
