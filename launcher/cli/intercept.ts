import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isNpmPathSpec, parsePackageSource } from "../provision/index.ts";
import { expandHome, PI_AGENT_DIR_VARIABLE, withMcpLoginDir } from "../shared/index.ts";
import { sandboxWriteRootOf, sandboxWriteRoots } from "../workspace/index.ts";
import { type CliDeps, hostAgentDirOf, pathsOf, writeLine } from "./core/deps.ts";
import { requireJobPi, resolveJobPi, sandboxReachOf, spawnHostJob } from "./core/host-pi.ts";
import { type HostRoute, hasLocalFlag, hostRoute } from "./host-routes.ts";

const runOnHost = async (
  deps: CliDeps,
  args: string[],
  options: { cwd: string; env?: Record<string, string> },
) => {
  const pi = await requireJobPi(deps);

  return spawnHostJob(deps, pi, args, options);
};

const inEmptyDir = (deps: CliDeps, args: string[], options: { env?: Record<string, string> } = {}) =>
  withMcpLoginDir(pathsOf(deps).stateDir, (cwd) => runOnHost(deps, args, { ...options, cwd }));

const hostEnv = (deps: CliDeps) => ({ [PI_AGENT_DIR_VARIABLE]: hostAgentDirOf(deps) });

const FILE_URL = /^file:\/\//;

const localPathOf = (text: string) => {
  try {
    return FILE_URL.test(text) ? fileURLToPath(text) : text;
  } catch {
    return text;
  }
};

const resolvedLocal = async (deps: CliDeps, text: string) => {
  const path = resolve(deps.cwd, expandHome(localPathOf(text), deps.home));
  const roots = await sandboxWriteRoots(await sandboxReachOf(deps));

  return { path, sandboxWritable: sandboxWriteRootOf(path, roots) !== undefined };
};

const NPM_PATH_REFUSAL =
  "is an npm spec that names a local path, which pinata cannot check against the folders a sandbox can rewrite";

const refuse = (deps: CliDeps, source: string) => {
  writeLine(deps.stderr, `pinata: ${source} ${NPM_PATH_REFUSAL}; not installed on the host`);

  return 1;
};

const sandboxWritableNotice = (source: string) =>
  `pinata: ${source} lies in the workspace root or a folder a sandbox has run in, which a sandbox can rewrite; pi on the host runs it as it is`;

const packageCommand = async (deps: CliDeps, argv: string[], source: string) => {
  const parsed = parsePackageSource(source);
  const [command = ""] = argv;

  if (isNpmPathSpec(parsed) && command === "install") {
    return refuse(deps, source);
  }

  const local = parsed.type === "local" ? await resolvedLocal(deps, parsed.path.trim()) : undefined;

  if (local?.sandboxWritable === true && command === "install") {
    writeLine(deps.stderr, sandboxWritableNotice(source));
  }

  const args = argv.map((arg) => (arg === source && local !== undefined ? local.path : arg));

  return inEmptyDir(deps, args);
};

const MCP_HOST_ACTIONS = new Set(["add", "remove", "login", "logout"]);

const MCP_PROJECT_ACTIONS = new Set(["add", "remove"]);

const mcpCommand = (deps: CliDeps, args: string[]) => {
  const [action = ""] = args;

  if (!MCP_HOST_ACTIONS.has(action)) {
    return undefined;
  }

  const env = hostEnv(deps);

  if (MCP_PROJECT_ACTIONS.has(action)) {
    return runOnHost(deps, ["mcp", ...args], { cwd: deps.cwd, env });
  }

  return inEmptyDir(deps, ["mcp", ...args], { env });
};

const packageSource = (args: string[]) => {
  if (hasLocalFlag(args)) {
    return undefined;
  }

  const sources = args.filter((arg) => !arg.startsWith("-"));

  return sources.length === 1 ? sources[0] : undefined;
};

const SELF_TARGETS = ["pi", "self", "--self"];

const SELF_SOURCES = ["pi", "self"];

const isSelfUpdate = (args: string[]) =>
  args.length === 0 || (args.length === 1 && SELF_TARGETS.includes(args[0] ?? ""));

const isExtensionValue = (args: string[], index: number) =>
  args[index - 1] === "--extension" && !(args[index] ?? "").startsWith("-");

const updatesSelf = (args: string[]) => {
  const flags = new Set(args.filter((arg) => arg.startsWith("-")));
  const [source] = args.filter((arg, index) => !arg.startsWith("-") && !isExtensionValue(args, index));

  if (flags.has("--models") || flags.has("--extension")) {
    return false;
  }

  if (source !== undefined) {
    return SELF_SOURCES.includes(source);
  }

  return flags.has("--self") || !flags.has("--extensions");
};

const noticeFollowedPi = async (deps: CliDeps) => {
  const followed = await resolveJobPi(deps);

  if (followed !== undefined) {
    writeLine(deps.stderr, `pinata: the sandbox follows pi ${followed.version} at the next launch`);
  }
};

const selfUpdate = async (deps: CliDeps) => {
  const code = await inEmptyDir(deps, ["update"], { env: hostEnv(deps) });

  if (code === 0) {
    await noticeFollowedPi(deps);
  }

  return code;
};

const PATH_LIKE = /^(\.|~|file:\/\/|[^:]*\/)/;

const updateSource = (args: string[]) =>
  args.find(
    (arg, index) =>
      !arg.startsWith("-") &&
      !isExtensionValue(args, index) &&
      !SELF_SOURCES.includes(arg) &&
      PATH_LIKE.test(arg),
  );

const updateArgv = async (deps: CliDeps, argv: string[], args: string[]) => {
  const source = updateSource(args);
  const parsed = source === undefined ? undefined : parsePackageSource(source);

  if (source === undefined || parsed?.type !== "local") {
    return argv;
  }

  const { path } = await resolvedLocal(deps, parsed.path.trim());

  return argv.map((arg) => (arg === source ? path : arg));
};

const hostUpdate = async (deps: CliDeps, argv: string[], args: string[]) => {
  const code = await inEmptyDir(deps, await updateArgv(deps, argv, args), { env: hostEnv(deps) });

  if (code === 0 && updatesSelf(args)) {
    await noticeFollowedPi(deps);
  }

  return code;
};

const updateCommand = (deps: CliDeps, argv: string[], args: string[]) =>
  isSelfUpdate(args) ? selfUpdate(deps) : hostUpdate(deps, argv, args);

const sandboxPiVersion = async (deps: CliDeps) => {
  const pi = await requireJobPi(deps);

  writeLine(deps.stdout, pi.version);

  return 0;
};

const routedJob = (deps: CliDeps, route: HostRoute) => {
  if (route.kind === "version") {
    return sandboxPiVersion(deps);
  }

  return route.kind === "cwd"
    ? runOnHost(deps, route.args, { cwd: deps.cwd, env: hostEnv(deps) })
    : inEmptyDir(deps, route.args, { env: hostEnv(deps) });
};

export const intercept = (
  argv: string[],
  deps: CliDeps,
): Promise<number | undefined> | number | undefined => {
  const route = hostRoute(argv);

  if (route !== undefined) {
    return routedJob(deps, route);
  }

  const [command, ...rest] = argv;

  if (command === "install" || command === "remove" || command === "uninstall") {
    const source = packageSource(rest);

    return source === undefined ? undefined : packageCommand(deps, argv, source);
  }

  if (command === "mcp") {
    return mcpCommand(deps, rest);
  }

  return command === "update" ? updateCommand(deps, argv, rest) : undefined;
};
