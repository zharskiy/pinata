import { dirname } from "node:path";
import { LauncherError, launcherRoot } from "../../shared/index.ts";
import { configCommand } from "../commands/config.ts";
import { doctorCommand } from "../commands/doctor.ts";
import { VERBOSE_FLAG } from "../commands/doctor-checks.ts";
import { egressCommand } from "../commands/egress.ts";
import { helpCommand, isHelpFlag } from "../commands/help.ts";
import { initCommand, YES_FLAG } from "../commands/init.ts";
import { listCommand } from "../commands/list.ts";
import { assertOptions, END_OF_OPTIONS } from "../commands/options.ts";
import { restartCommand } from "../commands/restart.ts";
import { statusCommand } from "../commands/status.ts";
import { stopCommand } from "../commands/stop.ts";
import { type CliDeps, writeLine } from "../core/deps.ts";
import { launcherVersion } from "../core/versions.ts";
import { isSet } from "../prompt/index.ts";
import { exitCodeOf } from "../run.ts";
import { install, NO_MCP_IMPORT_FLAG, NO_MCP_IMPORT_VARIABLE } from "./install.ts";
import { uninstall } from "./uninstall.ts";
import { update } from "./update.ts";

interface Command {
  run: (deps: CliDeps, args: string[], packageDir: string) => Promise<number> | number;
  options?: string[];
}

const SANDBOX_FLAG = "--sandbox";

const installCommand = (deps: CliDeps, args: string[], packageDir: string) =>
  install(deps, packageDir, {
    yes: args.includes(YES_FLAG),
    noMcpImport: args.includes(NO_MCP_IMPORT_FLAG) || isSet(deps.env[NO_MCP_IMPORT_VARIABLE]),
  });

const printVersion = async (deps: CliDeps) => {
  writeLine(deps.stdout, await launcherVersion());

  return 0;
};

const help: Command = { run: helpCommand };

const COMMANDS: Record<string, Command> = {
  install: { run: installCommand, options: [YES_FLAG, NO_MCP_IMPORT_FLAG, END_OF_OPTIONS] },
  update: { run: (deps, _args, packageDir) => update(deps, packageDir), options: [END_OF_OPTIONS] },
  uninstall: {
    run: (deps, args, packageDir) => uninstall(deps, packageDir, args.includes(SANDBOX_FLAG)),
    options: [SANDBOX_FLAG],
  },
  init: { run: initCommand, options: [YES_FLAG] },
  status: { run: statusCommand, options: [] },
  list: { run: listCommand, options: [] },
  doctor: { run: doctorCommand, options: [VERBOSE_FLAG] },
  config: { run: configCommand, options: [] },
  egress: { run: egressCommand },
  restart: { run: restartCommand, options: [] },
  stop: { run: stopCommand, options: [] },
  help,
  "-h": help,
  "--help": help,
  "--version": { run: printVersion },
};

const dispatch = (deps: CliDeps, [name = "help", ...args]: string[], packageDir: string) => {
  const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;

  if (command === undefined) {
    throw new LauncherError(`unknown command "pinata ${name}"`, "pinata help");
  }

  if (args.some(isHelpFlag)) {
    return helpCommand(deps);
  }

  if (command.options !== undefined) {
    assertOptions(name, args, command.options);
  }

  return command.run(deps, args, packageDir);
};

export const runPinata = (argv: string[], deps: CliDeps, packageDir = dirname(launcherRoot())) =>
  exitCodeOf(deps.stderr, () => dispatch(deps, argv, packageDir));
