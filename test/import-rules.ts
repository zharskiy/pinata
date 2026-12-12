import { readdirSync } from "node:fs";
import { basename, join } from "node:path";
import type { ICruiseOptions, IRegularForbiddenRuleType } from "dependency-cruiser";

export const LAUNCHER_GRAPH: Record<string, string[]> = {
  "sandbox-contract": [],
  shared: ["sandbox-contract"],
  config: ["shared"],
  workspace: ["shared", "vm"],
  vm: ["shared"],
  engine: ["shared"],
  proxy: ["config", "grants", "launches", "shared"],
  container: ["config", "engine", "sandbox-contract", "shared", "workspace"],
  image: ["config", "engine", "shared"],
  hostpi: ["config", "shared"],
  grants: ["shared"],
  launches: ["shared"],
  provision: ["config", "engine", "hostpi", "shared"],
  cli: [
    "config",
    "container",
    "engine",
    "grants",
    "hostpi",
    "image",
    "launches",
    "provision",
    "proxy",
    "sandbox-contract",
    "shared",
    "vm",
    "workspace",
  ],
  bin: ["cli"],
};

export const LAUNCHER_ROWS = [
  ["bin"],
  ["cli"],
  ["image", "container", "provision", "proxy"],
  ["workspace", "hostpi"],
  ["config", "grants", "launches", "vm", "engine"],
  ["shared"],
  ["sandbox-contract"],
];

export const CLI_NODES = ["prompt", "core"];
export const CLI_SURFACE = "surface";

export const CLI_GRAPH: Record<string, string[]> = {
  prompt: [],
  core: ["prompt"],
  [CLI_SURFACE]: ["core", "prompt"],
};

const CLI_PROMPT_BLOCKS = ["shared"];

const ROOT = join(import.meta.dirname, "..");
const BUILT_ENTRY =
  "^(?:launcher/cli/main\\.ts|launcher/dist/launcher/cli/main\\.js|\\.\\./dist/launcher/cli/main\\.js)$";
const PI_PACKAGE = "^node_modules/(?:@earendil-works/[^/]+|typebox)/";
const VITEST = "^node_modules/vitest/";
const TESTS = "(?:^|/)tests/";

export const EXTENSION_INDEPENDENCE = "extension-independence";

const alternation = (names: string[]) => `(?:${names.join("|")})`;

const rule = (
  name: string,
  comment: string,
  from: IRegularForbiddenRuleType["from"],
  to: IRegularForbiddenRuleType["to"],
): IRegularForbiddenRuleType => ({ name, comment, severity: "error", from, to });

const pluginsOf = (extension: string) => {
  const dir = join(ROOT, "pi-extensions", "extensions", extension, "api", "plugins");

  try {
    return readdirSync(dir, { recursive: true, encoding: "utf8" })
      .filter((path) => path.endsWith(".ts"))
      .map((path) => basename(path, ".ts"));
  } catch {
    return [];
  }
};

const pluginRules = () =>
  readdirSync(join(ROOT, "pi-extensions", "extensions")).flatMap((extension) => {
    const plugins = pluginsOf(extension);
    const owned = (names: string[]) =>
      `^pi-extensions/extensions/${extension}/(?:api/plugins/${alternation(names)}\\.ts$|(?:core|ui)/${alternation(names)}/)`;

    return plugins.map((plugin) =>
      rule(
        `plugin-isolation-${extension}-${plugin}`,
        `A plugin never imports another plugin's api, core or ui code.`,
        { path: owned([plugin]) },
        { path: owned(plugins.filter((other) => other !== plugin)) },
      ),
    );
  });

const IMPORT_RULES: IRegularForbiddenRuleType[] = [
  rule(
    "resolvable",
    "Every import resolves to a file or an installed package, so the rules below see where it goes.",
    { pathNot: "^launcher/bin/" },
    { couldNotResolve: true },
  ),
  rule(
    "helpers-standalone",
    "shared/helpers/ imports only node:* and its own files, vitest in its tests.",
    { path: "^shared/helpers/", pathNot: "^shared/helpers/tests/" },
    { pathNot: "^shared/helpers/(?!tests/)", dependencyTypesNot: ["core"] },
  ),
  rule(
    "helpers-tests",
    "shared/helpers/ imports only node:* and its own files, vitest in its tests.",
    { path: "^shared/helpers/tests/" },
    { pathNot: `^shared/helpers/|${VITEST}`, dependencyTypesNot: ["core"] },
  ),
  rule(
    "helpers-index",
    "shared/helpers/ is reached from outside only through shared/helpers/index.ts.",
    { pathNot: "^shared/helpers/" },
    { path: "^shared/helpers/(?!index\\.ts$)" },
  ),
  rule(
    "common-own-unit",
    "A shared/common/ unit imports only node:*, package dependencies, its own files and shared/helpers/index.ts, vitest in its tests.",
    { path: "^shared/common/([^/]+)/" },
    { dependencyTypes: ["local"], pathNot: "^(?:shared/common/$1/|shared/helpers/index\\.ts$)" },
  ),
  rule(
    "common-packages",
    "A shared/common/ unit imports only node:*, package dependencies, its own files and shared/helpers/index.ts, vitest in its tests.",
    { path: "^shared/common/", pathNot: TESTS },
    { dependencyTypesNot: ["core", "local", "npm"] },
  ),
  rule(
    "common-test-packages",
    "A shared/common/ unit imports only node:*, package dependencies, its own files and shared/helpers/index.ts, vitest in its tests.",
    { path: `^shared/common/.*${TESTS}` },
    { dependencyTypesNot: ["core", "local", "npm"], pathNot: VITEST },
  ),
  rule(
    "common-index",
    "A shared/common/ unit is reached from outside only through its index.ts.",
    { pathNot: "^shared/common/" },
    { path: "^shared/common/[^/]+/(?!index\\.ts$)" },
  ),
  rule(
    "pi-adapter-alone",
    "platform/pi-adapter/ imports no other platform/ layer.",
    { path: "^pi-extensions/platform/pi-adapter/" },
    { path: "^pi-extensions/platform/(?!pi-adapter/)" },
  ),
  rule(
    "platform-shared-index",
    "platform/shared/ is reached from outside only through its index.ts.",
    { pathNot: "^pi-extensions/platform/shared/" },
    { path: "^pi-extensions/platform/shared/(?!index\\.ts$)" },
  ),
  rule(
    EXTENSION_INDEPENDENCE,
    "Extensions never import each other, not even through index.ts, which is the entry point for pi and for tests.",
    { path: "^pi-extensions/extensions/([^/]+)/" },
    { path: "^pi-extensions/extensions/", pathNot: "^pi-extensions/extensions/$1/" },
  ),
  rule(
    "sandbox-contract",
    "No extension imports launcher/sandbox-contract/.",
    { path: "^pi-extensions/extensions/" },
    { path: "^launcher/sandbox-contract/" },
  ),
  rule(
    "sandbox-contract-own-files",
    "launcher/sandbox-contract/ imports only node:*, its own files and shared/helpers/index.ts.",
    { path: "^launcher/sandbox-contract/" },
    { dependencyTypes: ["local"], pathNot: "^(?:launcher/sandbox-contract/|shared/helpers/index\\.ts$)" },
  ),
  rule(
    "pi-extensions-launcher",
    "Nothing under pi-extensions/ imports launcher/.",
    { path: "^pi-extensions/" },
    { path: "^launcher/" },
  ),
  rule(
    "sandbox-contract-index",
    "launcher/sandbox-contract/ is reached from outside only through its index.ts.",
    { pathNot: "^launcher/sandbox-contract/" },
    { path: "^launcher/sandbox-contract/(?!index\\.ts$)" },
  ),
  rule(
    "launcher-relative",
    "launcher/ imports only node:*, launcher files, shared/common/<name>/index.ts and shared/helpers/index.ts.",
    { path: "^launcher/(?!tests/)" },
    {
      dependencyTypes: ["local"],
      pathNot: "^(?:launcher/|shared/helpers/index\\.ts$|shared/common/[^/]+/index\\.ts$)",
    },
  ),
  rule(
    "launcher-packages",
    "launcher/ imports no package; only launcher/hostpi/*.mjs reaches pi packages.",
    { path: "^launcher/(?!tests/|bin/)", pathNot: "^launcher/hostpi/[^/]+\\.mjs$" },
    { dependencyTypesNot: ["core", "local"] },
  ),
  rule(
    "launcher-pi-assets",
    "launcher/hostpi/*.mjs imports only node:*, launcher files and pi packages.",
    { path: "^launcher/hostpi/[^/]+\\.mjs$" },
    { dependencyTypesNot: ["core", "local"], pathNot: PI_PACKAGE },
  ),
  rule(
    "launcher-test-imports",
    "launcher/tests/ imports only node:*, vitest, launcher files and shared/helpers/index.ts.",
    { path: "^launcher/tests/" },
    { pathNot: `^(?:launcher/|shared/helpers/index\\.ts$)|${VITEST}`, dependencyTypesNot: ["core"] },
  ),
  rule(
    "launcher-index",
    "A launcher folder reaches another launcher folder only through its index.ts.",
    { path: "^launcher/((?!tests/|bin/)[^/]+)/" },
    { path: "^launcher/", pathNot: "^launcher/(?:$1/|[^/]+/index\\.ts$)" },
  ),
  rule(
    "launcher-test-index",
    "A launcher test folder reaches a launcher folder other than its own only through its index.ts.",
    { path: "^launcher/tests/([^/]+)" },
    { path: "^launcher/", pathNot: "^launcher/(?:tests/|$1/|[^/]+/index\\.ts$)" },
  ),
  rule(
    "launcher-bin",
    "launcher/bin/ imports only node:* and cli/main.",
    { path: "^launcher/bin/" },
    { pathNot: BUILT_ENTRY, dependencyTypesNot: ["core"] },
  ),
  rule(
    "launcher-tests",
    "Shipped launcher code never imports launcher/tests/.",
    { path: "^launcher/(?!tests/)" },
    { path: "^launcher/tests/" },
  ),
  rule(
    "launcher-test-support",
    "launcher/tests/support/ never imports the per-folder test suites.",
    { path: "^launcher/tests/support/" },
    { path: "^launcher/tests/(?!support/)" },
  ),
  rule(
    "cli-prompt-blocks",
    `cli/prompt/ imports only ${CLI_PROMPT_BLOCKS.join(", ")} among launcher blocks.`,
    { path: "^launcher/cli/prompt/" },
    { path: `^launcher/(?!cli/prompt/|${alternation(CLI_PROMPT_BLOCKS)}/)` },
  ),
  rule(
    "cli-prompt-index",
    "cli/prompt/ is reached only through cli/prompt/index.ts.",
    { path: "^launcher/", pathNot: "^launcher/(?:tests/|cli/prompt/)" },
    { path: "^launcher/cli/prompt/(?!index\\.ts$)" },
  ),
  ...pluginRules(),
];

export const CRUISED = ["launcher", "pi-extensions", "shared", "test"];

export const CRUISE_OPTIONS: ICruiseOptions = {
  baseDir: ROOT,
  parser: "swc",
  tsPreCompilationDeps: true,
  exoticRequireStrings: ["vi.mock", "vi.importActual"],
  doNotFollow: { path: "^(?:node_modules|launcher/dist)/" },
  enhancedResolveOptions: {
    exportsFields: ["exports"],
    conditionNames: ["import", "require", "node", "default"],
    extensions: [".ts", ".js", ".mjs", ".mts", ".cjs", ".cts"],
  },
  validate: true,
  ruleSet: { forbidden: IMPORT_RULES },
};
