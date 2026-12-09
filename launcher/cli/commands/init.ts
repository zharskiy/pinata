import { type Dirent, readdirSync } from "node:fs";
import { statfs } from "node:fs/promises";
import { join } from "node:path";
import {
  errorMessage,
  isDirectorySync,
  isPlainObject,
  signalExitCode,
} from "../../../shared/helpers/index.ts";
import { getPath, validateConfigFile } from "../../config/index.ts";
import { LauncherError, launcherRoot, tildeForm } from "../../shared/index.ts";
import type { VmApplied } from "../../vm/index.ts";
import { hostBinds } from "../../workspace/index.ts";
import type { Backend } from "../core/backend.ts";
import { vmSessions } from "../core/busy.ts";
import { type CliDeps, pathsOf, writeNotices } from "../core/deps.ts";
import { type Steps, stepsOf } from "../core/steps.ts";
import { assertVmFitsHost, forgetVm, prepareVmDirs, vmSharesFor } from "../core/vm.ts";
import {
  findTerminal,
  isSet,
  promptsFor,
  realTimers,
  type Timers,
  type Ui,
  withTerminal,
} from "../prompt/index.ts";
import { applyPlan, stepsFrontEnd } from "../setup/apply.ts";
import { detectHost } from "../setup/detect.ts";
import { readConfigText, readDocument, writeDocument } from "../setup/document.ts";
import { runSetup, type SetupInput } from "../setup/flow.ts";
import { answersForYes, configuredRoot, isFirstRun, NO_ROOT, planOf } from "../setup/plan.ts";
import { invalidText, NOTHING_TO_DO, nextCommand } from "../setup/screens.ts";
import type {
  Answers,
  ApplyEffects,
  ApplyEvent,
  ApplyFrontEnd,
  ConfigDocument,
  DocumentRead,
  HostFacts,
  SetupIo,
  SharePlan,
} from "../setup/types.ts";

export const YES_FLAG = "--yes";

const SETUP_HINT =
  "pass --yes to keep the current settings and apply them; PINATA_ROOT names the folder that holds your projects";

interface SetupContext {
  backend: Backend;
  stateDir: string;
  configFile: string;
}

const contextOf = (deps: CliDeps): SetupContext => {
  const paths = pathsOf(deps);

  return { backend: deps.backend(), stateDir: paths.stateDir, configFile: paths.userConfigFile };
};

const readConfig = async (file: string): Promise<DocumentRead> =>
  readDocument(file, await readConfigText(file));

const detectFor = (deps: CliDeps, context: SetupContext) => (document: ConfigDocument) =>
  detectHost({
    home: deps.home,
    cwd: deps.cwd,
    env: deps.env,
    machine: deps.machine,
    stateDir: context.stateDir,
    configFile: context.configFile,
    docsFile: join(launcherRoot(), "CONFIGURATION.md"),
    configRoot: configuredRoot(document),
    firstRun: isFirstRun(document),
    backend: context.backend,
    statfs: deps.statfs ?? statfs,
  });

const bindEntriesOf = (read: DocumentRead) => {
  const binds = read.ok ? getPath(read.document.value, "mounts.binds") : undefined;

  return (Array.isArray(binds) ? binds : []).filter(
    (entry): entry is { source: string; target: string } =>
      isPlainObject(entry) && typeof entry.source === "string" && typeof entry.target === "string",
  );
};

const vmPlanFor = (deps: CliDeps, read: DocumentRead, root: string) => {
  const binds = hostBinds(bindEntriesOf(read), { home: deps.home, env: deps.env, roots: [root] });

  return vmSharesFor(deps, root, binds);
};

const sharePlanFor =
  (deps: CliDeps, read: DocumentRead) =>
  (root: Answers["root"]): SharePlan => {
    if (root === undefined) {
      return { problem: NO_ROOT };
    }

    try {
      return { shares: vmPlanFor(deps, read, root).shares };
    } catch (error) {
      return { problem: errorMessage(error) };
    }
  };

const shareNoticesFor = (deps: CliDeps, read: DocumentRead, root: Answers["root"]) => {
  if (root === undefined) {
    return [];
  }

  try {
    return vmPlanFor(deps, read, root).notices;
  } catch {
    return [];
  }
};

const effectsFor = (deps: CliDeps, context: SetupContext): ApplyEffects => ({
  write: writeDocument,
  vm: async (action, progress): Promise<VmApplied> => {
    if (action.kind !== "create" && action.kind !== "restart") {
      return "unchanged";
    }

    assertVmFitsHost(deps, action.size);

    await prepareVmDirs(deps);

    return context.backend.vm.apply(
      { size: action.size, shares: action.shares },
      {
        busy: () => vmSessions(context.backend, context.stateDir),
        progress,
        beforeCreate: forgetVm(context.stateDir),
      },
    );
  },
});

const isFolderEntry = (dir: string, entry: Dirent) =>
  entry.isDirectory() || (entry.isSymbolicLink() && isDirectorySync(join(dir, entry.name)));

const folderNames = (dir: string) =>
  readdirSync(dir, { withFileTypes: true })
    .filter((entry) => isFolderEntry(dir, entry))
    .map((entry) => entry.name);

const invalidConfig = (file: string, read: Extract<DocumentRead, { ok: false }>) => {
  const { problem, fix } = invalidText(read);

  return new LauncherError(`${file} ${problem}: ${read.message}`, fix);
};

type FrontOf = (facts: HostFacts, timers: Timers) => ApplyFrontEnd;

export const planAll = async (deps: CliDeps, factsFor = (facts: HostFacts) => facts) => {
  const context = contextOf(deps);
  const read = await readConfig(context.configFile);

  if (!read.ok) {
    throw invalidConfig(context.configFile, read);
  }

  const document = read.document;

  validateConfigFile(document.value, document.file);

  const facts = factsFor(await detectFor(deps, context)(document));
  const answers = answersForYes(document, facts, deps.env);
  const plan = planOf(document, answers, facts, sharePlanFor(deps, read)(answers.root));

  if (plan.problems.length > 0) {
    throw new LauncherError(plan.problems.join("; "), `fix ${context.configFile}`);
  }

  if (plan.vm.kind === "create" || plan.vm.kind === "restart") {
    assertVmFitsHost(deps, plan.vm.size);
  }

  return { context, read, document, facts, answers, plan };
};

export type Planned = Awaited<ReturnType<typeof planAll>>;

export const applyAll = (deps: CliDeps, planned: Planned, frontOf: FrontOf) => {
  const { context, read, document, facts, answers, plan } = planned;

  writeNotices(deps, shareNoticesFor(deps, read, answers.root));

  const front = frontOf(facts, { ...realTimers, now: deps.now });

  return applyPlan(front, effectsFor(deps, context), document, { plan, answers });
};

export const acceptAll = async (deps: CliDeps, frontOf: FrontOf) =>
  applyAll(deps, await planAll(deps), frontOf);

const closingFrontEnd = (steps: Steps, facts: HostFacts, timers: Timers): ApplyFrontEnd => {
  const front = stepsFrontEnd(steps, facts, timers);

  const report = (event: ApplyEvent) => {
    if (event.kind === "nothing-to-do") {
      steps.close(NOTHING_TO_DO);

      return;
    }

    if (event.kind === "done" && event.vmReady) {
      steps.close("The sandbox is ready.", [
        ["Start", nextCommand(event.root, facts)],
        ["Settings", tildeForm(facts.configFile, facts.home)],
        ["Check", "pinata doctor"],
      ]);

      return;
    }

    if (event.kind === "done") {
      steps.close("The settings are saved.");

      return;
    }

    front.report(event);
  };

  return { ...front, report };
};

const ioOf = (ui: Ui): SetupIo => ({
  prompts: promptsFor(ui),
  plain: ui.mode === "plain",
  now: ui.timers.now,
});

const signalExit = () => {
  const state: { resolve?: (code: number) => void } = {};
  const exited = new Promise<number>((resolve) => {
    state.resolve = resolve;
  });

  return { exited, onSignal: (signal: NodeJS.Signals) => state.resolve?.(signalExitCode(signal)) };
};

export const inTerminal = <T>(deps: CliDeps, ui: Ui, run: () => Promise<T>) => {
  const signal = signalExit();
  const guards = { signals: deps.signals ?? process, exits: process, onSignal: signal.onSignal };

  return withTerminal(ui, guards, () => Promise.race([run(), signal.exited]));
};

const ask = (deps: CliDeps, ui: Ui) => {
  const context = contextOf(deps);

  const setup = async () => {
    const read = await readConfig(context.configFile);
    const input: SetupInput = {
      read,
      configFile: context.configFile,
      home: deps.home,
      env: deps.env,
      readdir: folderNames,
      detect: detectFor(deps, context),
      sharePlan: sharePlanFor(deps, read),
    };

    return runSetup(ioOf(ui), input, effectsFor(deps, context));
  };

  return inTerminal(deps, ui, setup);
};

export const terminalOf = (deps: CliDeps) =>
  findTerminal({
    stdin: deps.terminal.stdin,
    stderr: deps.terminal.stderr,
    env: deps.env,
    plain: isSet(deps.env.PINATA_PLAIN),
    openTty: deps.openTty,
  });

export const initCommand = async (deps: CliDeps, args: string[]) => {
  if (args.includes(YES_FLAG)) {
    const steps = stepsOf(deps);

    return acceptAll(deps, (facts, timers) => closingFrontEnd(steps, facts, timers));
  }

  if (isSet(deps.env.CI)) {
    throw new LauncherError("pinata init asks questions, and CI is set", SETUP_HINT);
  }

  const ui = terminalOf(deps);

  if (ui === undefined) {
    throw new LauncherError("pinata init asks questions and needs a terminal", SETUP_HINT);
  }

  return ask(deps, ui);
};
