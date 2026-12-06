import { readdirSync } from "node:fs";
import { basename, join } from "node:path";
import type { ICruiseOptions, IRegularForbiddenRuleType } from "dependency-cruiser";

export const LAUNCHER_GRAPH: Record<string, string[]> = {
  shared: [],
  config: ["shared"],
  workspace: ["shared", "vm"],
  vm: ["shared"],
  engine: ["shared"],
  proxy: ["config", "grants", "launches", "shared"],
  container: ["config", "engine", "shared", "workspace"],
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
];

export const LAUNCHER_ENTRY_FOLDERS = ["bin"];
export const CLI_NODES = ["prompt", "core"];
export const CLI_SURFACE = "surface";

export const CLI_GRAPH: Record<string, string[]> = {
  prompt: [],
  core: ["prompt"],
  [CLI_SURFACE]: ["core", "prompt"],
};

export const CLI_PROMPT_BLOCKS = ["shared"];

const ROOT = join(import.meta.dirname, "..");
const BUILT_ENTRY =
  "^(?:launcher/cli/main\\.ts|launcher/dist/launcher/cli/main\\.js|\\.\\./dist/launcher/cli/main\\.js)$";
const PI_PACKAGE = "^node_modules/(?:@earendil-works/[^/]+|typebox)/";
const VITEST = "^node_modules/vitest/";
const TESTS = "(?:^|/)tests/";
const CLI_SURFACE_PATH = `^launcher/cli/(?!(?:${CLI_NODES.join("|")})/)`;

const alternation = (names: string[]) => `(?:${names.join("|")})`;

const rule = (
  name: string,
  comment: string,
  from: IRegularForbiddenRuleType["from"],
  to: IRegularForbiddenRuleType["to"],
): IRegularForbiddenRuleType => ({ name, comment, severity: "error", from, to });

const cliNodePath = (node: string) => (node === CLI_SURFACE ? CLI_SURFACE_PATH : `^launcher/cli/${node}/`);

const launcherGraphRules = () =>
  Object.entries(LAUNCHER_GRAPH).map(([block, allowed]) =>
    rule(
      `launcher-graph-${block}`,
      `launcher/${block}/ imports only ${allowed.length > 0 ? allowed.join(", ") : "no other block"}.`,
      { path: `^launcher/${block}/` },
      { path: `^launcher/(?!${alternation([block, ...allowed, "dist"])}/)` },
    ),
  );

const cliGraphRules = () =>
  Object.entries(CLI_GRAPH).flatMap(([node, allowed]) =>
    Object.keys(CLI_GRAPH)
      .filter((other) => other !== node && !allowed.includes(other))
      .map((other) =>
        rule(
          `cli-graph-${node}-${other}`,
          `The cli ${node} node never imports the cli ${other} node.`,
          { path: cliNodePath(node) },
          { path: cliNodePath(other) },
        ),
      ),
  );

const pluginsOf = (extension: string) => {
  const dir = join(ROOT, "extensions", extension, "api", "plugins");

  try {
    return readdirSync(dir, { recursive: true, encoding: "utf8" })
      .filter((path) => path.endsWith(".ts"))
      .map((path) => basename(path, ".ts"));
  } catch {
    return [];
  }
};

const pluginRules = () =>
  readdirSync(join(ROOT, "extensions")).flatMap((extension) => {
    const plugins = pluginsOf(extension);
    const owned = (names: string[]) =>
      `^extensions/${extension}/(?:api/plugins/${alternation(names)}\\.ts$|(?:core|ui)/${alternation(names)}/)`;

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
    "helpers/ imports only node:* and its own files, vitest in its tests.",
    { path: "^helpers/", pathNot: "^helpers/tests/" },
    { pathNot: "^helpers/(?!tests/)", dependencyTypesNot: ["core"] },
  ),
  rule(
    "helpers-tests",
    "helpers/ imports only node:* and its own files, vitest in its tests.",
    { path: "^helpers/tests/" },
    { pathNot: `^helpers/|${VITEST}`, dependencyTypesNot: ["core"] },
  ),
  rule(
    "helpers-index",
    "helpers/ is reached from outside only through helpers/index.ts.",
    { pathNot: "^helpers/" },
    { path: "^helpers/(?!index\\.ts$)" },
  ),
  rule(
    "common-own-unit",
    "A common/ unit imports only node:*, package dependencies, its own files and helpers/index.ts, vitest in its tests.",
    { path: "^common/([^/]+)/" },
    { dependencyTypes: ["local"], pathNot: "^(?:common/$1/|helpers/index\\.ts$)" },
  ),
  rule(
    "common-packages",
    "A common/ unit imports only node:*, package dependencies, its own files and helpers/index.ts, vitest in its tests.",
    { path: "^common/", pathNot: TESTS },
    { dependencyTypesNot: ["core", "local", "npm"] },
  ),
  rule(
    "common-test-packages",
    "A common/ unit imports only node:*, package dependencies, its own files and helpers/index.ts, vitest in its tests.",
    { path: `^common/.*${TESTS}` },
    { dependencyTypesNot: ["core", "local", "npm"], pathNot: VITEST },
  ),
  rule(
    "common-index",
    "A common/ unit is reached from outside only through its index.ts.",
    { pathNot: "^common/" },
    { path: "^common/[^/]+/(?!index\\.ts$)" },
  ),
  rule(
    "sandbox-contract",
    "No extension imports common/sandbox-contract/.",
    { path: "^extensions/" },
    { path: "^common/sandbox-contract/" },
  ),
  rule(
    "launcher-relative",
    "launcher/ imports only node:*, launcher files, common/<name>/index.ts and helpers/index.ts.",
    { path: "^launcher/(?!tests/)" },
    { dependencyTypes: ["local"], pathNot: "^(?:launcher/|helpers/index\\.ts$|common/[^/]+/index\\.ts$)" },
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
    "launcher/tests/ imports only node:*, vitest, launcher files and helpers/index.ts.",
    { path: "^launcher/tests/" },
    { pathNot: `^(?:launcher/|helpers/index\\.ts$)|${VITEST}`, dependencyTypesNot: ["core"] },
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
  ...launcherGraphRules(),
  ...cliGraphRules(),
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

export const CRUISED = ["common", "extensions", "helpers", "launcher", "platform", "test"];

export const CRUISE_OPTIONS: ICruiseOptions = {
  baseDir: ROOT,
  parser: "swc",
  tsPreCompilationDeps: true,
  exoticRequireStrings: ["vi.mock", "vi.importActual"],
  exclude: { path: "/node_modules/" },
  doNotFollow: { path: "^(?:node_modules|launcher/dist)/" },
  enhancedResolveOptions: {
    exportsFields: ["exports"],
    conditionNames: ["import", "require", "node", "default"],
    extensions: [".ts", ".js", ".mjs", ".mts", ".cjs", ".cts"],
  },
  validate: true,
  ruleSet: { forbidden: IMPORT_RULES },
};
