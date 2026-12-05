import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, posix, relative, resolve, sep } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");
const TEST = join(ROOT, "test");
const FRAMEWORK = join(TEST, "framework");
const EVALS = join(TEST, "evals");
const EXTENSIONS = join(ROOT, "extensions");
const PLATFORM = join(ROOT, "platform");
const LAYERS = ["pi-adapter", "shared", "ui-kit", "extension-manager"].map((name) => join(PLATFORM, name));
const LAUNCHER = join(ROOT, "launcher");
const COMMON = join(ROOT, "common");
const HELPERS = join(ROOT, "helpers");
const HELPERS_INDEX = join(HELPERS, "index.ts");
const LAUNCHER_ENTRY_FOLDERS = ["bin"];
const LAUNCHER_BUILD = "dist";
const LAUNCHER_ENTRY_TARGETS = [
  join(LAUNCHER, "cli", "main.ts"),
  join(LAUNCHER, LAUNCHER_BUILD, "launcher", "cli", "main.js"),
];
const LAUNCHER_TEST_PACKAGES = ["vitest"];
const PI_PACKAGE_REFERENCE =
  /(?:from\s*|import\s*\(\s*|import\s+|require\s*\(\s*|\.resolve\s*\(\s*)["'`](?:@earendil-works\/|typebox["'`/])/;
const LAUNCHER_PI_ASSET = /^hostpi\/[^/]+\.mjs$/;
const LAUNCHER_TESTS = "tests";
const LAUNCHER_TEST_SUPPORT = "support";
const LAUNCHER_GRAPH: Record<string, string[]> = {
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
const LAUNCHER_ROWS = [
  ["bin"],
  ["cli"],
  ["image", "container", "provision", "proxy"],
  ["workspace", "hostpi"],
  ["config", "grants", "launches", "vm", "engine"],
  ["shared"],
];
const CLI = join(LAUNCHER, "cli");
const CLI_NODES = ["prompt", "core"];
const CLI_SURFACE = "surface";
const CLI_GRAPH: Record<string, string[]> = {
  prompt: [],
  core: ["prompt"],
  [CLI_SURFACE]: ["core", "prompt"],
};
const CLI_NODE_BLOCKS: Record<string, string[]> = { prompt: ["shared"] };
const CLI_INDEX_ONLY = ["prompt"];
const CODE_ROOTS = [...LAYERS, EXTENSIONS, TEST, LAUNCHER, COMMON, HELPERS];
const EXTENSION_ENTRIES = [
  "index.ts",
  "api",
  "core",
  "ui",
  "tests",
  "prompts",
  "agents",
  "README.md",
  "ARCHITECTURE.md",
];
const MAX_DEPTH = 3;
const SOURCE_FILE = /\.(?:[cm]?[jt]s|[jt]sx)$/;

const exists = (path: string) => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

const extensionDirs = () =>
  readdirSync(EXTENSIONS)
    .map((name) => join(EXTENSIONS, name))
    .filter(exists);

const entriesOf = (dir: string) =>
  readdirSync(dir)
    .filter((name) => name !== "node_modules")
    .map((name) => join(dir, name));

const foldersIn = (dir: string): string[] =>
  exists(dir)
    ? entriesOf(dir)
        .filter(exists)
        .flatMap((path) => [path, ...foldersIn(path)])
    : [];

const isSourceFile = (path: string) => SOURCE_FILE.test(path);

const sourceFiles = (dir: string): string[] =>
  exists(dir)
    ? entriesOf(dir).flatMap((path) => {
        if (path === join(LAUNCHER, LAUNCHER_BUILD)) {
          return [];
        }

        if (exists(path)) {
          return sourceFiles(path);
        }

        return isSourceFile(path) ? [path] : [];
      })
    : [];

const allFiles = () => CODE_ROOTS.flatMap(sourceFiles);

const isInside = (dir: string) => (path: string) => path.startsWith(`${dir}${sep}`);

const specifiersIn = (text: string) =>
  [
    ...text.matchAll(
      /(?:import|export)[^"'`]*?from\s+["'`]([^"'`]+)["'`]|import\(\s*["'`]([^"'`]+)["'`]\s*\)|import\s+["'`]([^"'`]+)["'`]/g,
    ),
  ].map((match) => match[1] ?? match[2] ?? match[3] ?? "");

const allSpecifiersOf = (file: string) => specifiersIn(readFileSync(file, "utf8"));

const specifiersOf = (file: string) => allSpecifiersOf(file).filter((specifier) => specifier.startsWith("."));

const importsOf = (file: string) => specifiersOf(file).map((specifier) => resolve(dirname(file), specifier));

const isNormalised = (specifier: string) => {
  const dotted = specifier.startsWith("./");
  const body = dotted ? specifier.slice(2) : specifier;

  return posix.normalize(body) === body && !(dotted && body.startsWith(".."));
};

const pluginOwner = (extension: string, plugins: string[]) => (path: string) => {
  const [area, folder, ...rest] = relative(extension, path).split(sep);

  if (area === "api" && folder === "plugins" && rest.length === 1) {
    return basename(rest[0] ?? "", ".ts");
  }

  const owned = (area === "core" || area === "ui") && plugins.includes(folder ?? "") && rest.length > 0;

  return owned ? folder : undefined;
};

const crossPluginImports = (extension: string) => {
  const pluginDir = join(extension, "api", "plugins");
  const plugins = sourceFiles(pluginDir).map((file) => basename(file, ".ts"));
  const ownerOf = pluginOwner(extension, plugins);

  return ["api", "core", "ui"]
    .flatMap((area) => sourceFiles(join(extension, area)))
    .flatMap((file) => {
      const own = ownerOf(file);

      if (own === undefined) {
        return [];
      }

      return importsOf(file)
        .filter((target) => {
          const other = ownerOf(target);

          return other !== undefined && other !== own;
        })
        .map((target) => `${relative(ROOT, file)} imports ${relative(ROOT, target)}`);
    });
};

const launcherFiles = sourceFiles;

const launcherFolderOf = (path: string) => relative(LAUNCHER, path).split(sep)[0] ?? "";

const isLauncherTest = (file: string) => launcherFolderOf(file) === "tests";

const isLauncherPiAsset = (file: string) =>
  LAUNCHER_PI_ASSET.test(relative(LAUNCHER, file).split(sep).join("/"));

const PI_PACKAGE_DIRS = [join(ROOT, "platform", "pi-adapter"), join(FRAMEWORK, "pi")];

const mayReferencePi = (path: string) =>
  isLauncherPiAsset(path) || PI_PACKAGE_DIRS.some((dir) => isInside(dir)(path));

const piReferences = (files: Array<{ path: string; text: string }>) =>
  files
    .filter((file) => !mayReferencePi(file.path) && PI_PACKAGE_REFERENCE.test(file.text))
    .map((file) => relative(ROOT, file.path));

const commonUnitOf = (path: string) => relative(COMMON, path).split(sep)[0] ?? "";

const isCommonIndex = (target: string) =>
  isInside(COMMON)(target) && target === join(COMMON, commonUnitOf(target), "index.ts");

const isAllowedLauncherSpecifier = (file: string) => (specifier: string) => {
  if (specifier.startsWith("node:")) {
    return true;
  }

  if (isLauncherPiAsset(file) && PI_PACKAGE_REFERENCE.test(`from "${specifier}"`)) {
    return true;
  }

  if (specifier.startsWith(".")) {
    const target = resolve(dirname(file), specifier);

    return (
      isInside(LAUNCHER)(target) ||
      target === HELPERS_INDEX ||
      (!isLauncherTest(file) && isCommonIndex(target))
    );
  }

  return isLauncherTest(file) && LAUNCHER_TEST_PACKAGES.includes(specifier);
};

const launcherTestFolderOf = (path: string) =>
  relative(join(LAUNCHER, LAUNCHER_TESTS), path).split(sep)[0] ?? "";

const isLauncherIndex = (target: string) => target === join(LAUNCHER, launcherFolderOf(target), "index.ts");

const isInnerLauncherImport = (file: string) => (target: string) => {
  const from = launcherFolderOf(file);
  const to = launcherFolderOf(target);

  if (from === LAUNCHER_TESTS) {
    return to !== LAUNCHER_TESTS && to !== launcherTestFolderOf(file) && !isLauncherIndex(target);
  }

  if (LAUNCHER_ENTRY_FOLDERS.includes(from)) {
    return !LAUNCHER_ENTRY_TARGETS.includes(target);
  }

  return from !== to && !isLauncherIndex(target);
};

const shippedLauncherFiles = () => launcherFiles(LAUNCHER).filter((file) => !isLauncherTest(file));

const launcherEdges = () =>
  shippedLauncherFiles().flatMap((file) => {
    const from = launcherFolderOf(file);

    return importsOf(file)
      .filter(isInside(LAUNCHER))
      .map(launcherFolderOf)
      .filter((to) => to !== from && to !== LAUNCHER_BUILD)
      .map((to) => ({ from, to }));
  });

const launcherGraph = () => {
  const edges = launcherEdges();
  const folders = [...new Set(shippedLauncherFiles().map(launcherFolderOf))];

  return Object.fromEntries(
    folders.map((from) => [
      from,
      [...new Set(edges.filter((edge) => edge.from === from).map((edge) => edge.to))].sort(),
    ]),
  );
};

const launcherRowOf = (block: string) => LAUNCHER_ROWS.findIndex((row) => row.includes(block));

const DYNAMIC_IMPORT = /\bimport\s*\(/g;
const PLAIN_IMPORT_ARGUMENT = /^\s*(?:"[^"]*"|'[^']*'|`[^`$]*`)\s*\)/;

const nonLiteralImportLines = (text: string) =>
  [...text.matchAll(DYNAMIC_IMPORT)]
    .filter((match) => !PLAIN_IMPORT_ARGUMENT.test(text.slice((match.index ?? 0) + match[0].length)))
    .map((match) => text.slice(0, match.index).split("\n").length);

const nonLiteralImports = (file: string) =>
  nonLiteralImportLines(readFileSync(file, "utf8")).map((at) => `${repoPathOf(file)}:${at}`);

const cliNodeOf = (path: string) => {
  const first = relative(CLI, path).split(sep)[0] ?? "";

  return CLI_NODES.includes(first) ? first : CLI_SURFACE;
};

const cliGraph = () => {
  const files = shippedLauncherFiles().filter(isInside(CLI));
  const edges = files.flatMap((file) => {
    const from = cliNodeOf(file);

    return importsOf(file)
      .filter(isInside(CLI))
      .map(cliNodeOf)
      .filter((to) => to !== from)
      .map((to) => ({ from, to }));
  });
  const nodes = [...new Set(files.map(cliNodeOf))];

  return Object.fromEntries(
    nodes.map((from) => [
      from,
      [...new Set(edges.filter((edge) => edge.from === from).map((edge) => edge.to))].sort(),
    ]),
  );
};

const LINT_BOUNDARY =
  "The boundary is deliberate: move the code to the block that owns it, see the Blocks table in launcher/ARCHITECTURE.md, rather than suppress this or edit biome.json.";

const listed = (items: string[], word: string) =>
  items.length > 1 ? `${items.slice(0, -1).join(", ")} ${word} ${items.at(-1)}` : (items[0] ?? "");

const restrictedImports = (includes: string, patterns: Array<{ group: string[]; message: string }>) => ({
  includes: [includes],
  linter: { rules: { style: { noRestrictedImports: { level: "error", options: { patterns } } } } },
});

const subfoldersOf = (dir: string) =>
  entriesOf(dir)
    .filter(exists)
    .map((path) => basename(path))
    .sort();

const blockImportRule = (block: string, allowed = LAUNCHER_GRAPH[block] ?? [], name = block) => {
  const reachable = [
    "node:*",
    "its own files",
    ...allowed.map((other) => `${other}/index.ts`),
    "common/<name>/index.ts",
    "helpers/index.ts",
  ];

  return {
    group: [
      "**",
      "!node:*",
      "!node:*/**",
      "!./**",
      "!../*.ts",
      ...subfoldersOf(join(LAUNCHER, block)).map((folder) => `!../${folder}/**`),
      ...allowed.map((other) => `!**/../${other}/index.ts`),
      "!**/../common/*/index.ts",
      "!**/../helpers/index.ts",
    ],
    message: `${name}/ imports only ${listed(reachable, "and")}. ${LINT_BOUNDARY}`,
  };
};

const cliNodeBlockRule = (node: string) =>
  CLI_NODE_BLOCKS[node] === undefined
    ? blockImportRule("cli")
    : blockImportRule("cli", CLI_NODE_BLOCKS[node], `cli/${node}`);

const cliIndexOnlyRules = (node: string) =>
  CLI_INDEX_ONLY.filter((other) => other !== node).map((other) => ({
    group: [`**/${other}/**`, `!**/${other}/index.ts`],
    message: `cli/${other}/ is reached only through cli/${other}/index.ts. ${LINT_BOUNDARY}`,
  }));

const cliSurfaceFolders = () => subfoldersOf(CLI).filter((name) => !CLI_NODES.includes(name));

const cliNodeImportRule = (node: string) => {
  const allowed = CLI_GRAPH[node] ?? [];
  const forbidden = CLI_NODES.filter((other) => other !== node && !allowed.includes(other));
  const surface = allowed.includes(CLI_SURFACE) ? [] : cliSurfaceFolders();
  const folders = [...forbidden, ...surface];
  const entries = surface.length > 0 ? ["../*.ts"] : [];
  const named = [...folders.map((name) => `cli/${name}/`), ...entries.map(() => "a cli/ entry file")];

  return {
    group: [...folders.map((name) => `**/${name}/**`), ...entries],
    message: `cli/${node}/ never imports ${listed(named, "or")}. ${LINT_BOUNDARY}`,
  };
};

const launcherLintOverrides = () =>
  Object.keys(LAUNCHER_GRAPH)
    .filter((block) => !LAUNCHER_ENTRY_FOLDERS.includes(block))
    .sort()
    .flatMap((block) => [
      restrictedImports(`launcher/${block}/**`, [
        blockImportRule(block),
        ...(block === "cli" ? cliIndexOnlyRules(CLI_SURFACE) : []),
      ]),
      ...(block === "cli"
        ? CLI_NODES.map((node) =>
            restrictedImports(`launcher/cli/${node}/**`, [
              cliNodeBlockRule(node),
              cliNodeImportRule(node),
              ...cliIndexOnlyRules(node),
            ]),
          )
        : []),
    ]);

const LAUNCHER_LINT_INCLUDES = /^launcher\/.+\/\*\*$/;

const biomeConfig = () =>
  JSON.parse(readFileSync(join(ROOT, "biome.json"), "utf8")) as {
    overrides: Array<{
      includes: string[];
      linter?: { rules?: { style?: { noRestrictedImports?: unknown } } };
    }>;
  };

const LINT_SUPPRESSION =
  /biome-ignore\S*\s+lint(?:\/plugin(?:\/[\w-]+)?|\/style(?:\/noRestrictedImports)?)?(?![\w/])/;

const lintSuppressions = (files: string[]) =>
  files.flatMap((file) =>
    readFileSync(file, "utf8")
      .split("\n")
      .map((line, index) => ({ line, at: index + 1 }))
      .filter(({ line }) => LINT_SUPPRESSION.test(line))
      .map(({ at }) => `${repoPathOf(file)}:${at}`),
  );

const LAUNCHER_SCHEMA = /^schema\/[^/]+\.json$/;
const VM_KNOWLEDGE = /colima|(?<![a-z])lima/i;
const VM_FOLDER = "vm";
const VM_KNOWLEDGE_ALLOWED = {
  token: '".colima"',
  files: ["config/validate.ts", "workspace/mounts.ts"],
};
const ENGINE_FOLDER = "engine";
const ENGINE_API =
  /\b(HostConfig|NetworkMode|NetworkingConfig|EndpointsConfig|CapAdd|CapDrop|SecurityOpt|Tmpfs|ReadonlyRootfs|PidsLimit|NanoCpus|AutoRemove)\b|["'`]\/(containers|images|networks|volumes|exec|build|_ping)\b|["'`]container:|com\.docker\./;

const launcherPathOf = (file: string) => relative(LAUNCHER, file).split(sep).join(posix.sep);

const repoPathOf = (file: string) => relative(ROOT, file).split(sep).join(posix.sep);

const shippedLauncherTree = (dir: string): string[] =>
  entriesOf(dir).flatMap((path) => {
    if (exists(path)) {
      return [LAUNCHER_TESTS, LAUNCHER_BUILD].includes(relative(LAUNCHER, path))
        ? []
        : shippedLauncherTree(path);
    }

    return path.endsWith(".md") ? [] : [path];
  });

const vmKnowledgeScanned = () => [
  ...shippedLauncherTree(LAUNCHER).filter(
    (file) => launcherFolderOf(file) !== VM_FOLDER && !LAUNCHER_SCHEMA.test(launcherPathOf(file)),
  ),
  ...[COMMON, PLATFORM, EXTENSIONS, HELPERS].flatMap(shippedFiles),
];

const withoutAllowedToken = (path: string, line: string) =>
  VM_KNOWLEDGE_ALLOWED.files.includes(path) ? line.replaceAll(VM_KNOWLEDGE_ALLOWED.token, "") : line;

const vmKnowledgeHits = (files: string[]) =>
  files.flatMap((file) => {
    const path = launcherPathOf(file);

    return readFileSync(file, "utf8")
      .split("\n")
      .map((line, index) => ({ line: withoutAllowedToken(path, line), at: index + 1 }))
      .filter(({ line }) => VM_KNOWLEDGE.test(line))
      .map(({ at }) => `${repoPathOf(file)}:${at}`);
  });

const engineApiScanned = () =>
  shippedLauncherTree(LAUNCHER).filter((file) => launcherFolderOf(file) !== ENGINE_FOLDER);

const engineApiHits = (files: string[]) =>
  files.flatMap((file) =>
    readFileSync(file, "utf8")
      .split("\n")
      .map((line, index) => ({ line, at: index + 1 }))
      .filter(({ line }) => ENGINE_API.test(line))
      .map(({ at }) => `${repoPathOf(file)}:${at}`),
  );

const SANDBOX_CONTRACT = join(COMMON, "sandbox-contract");
const SANDBOX_CONTRACT_NAMES = [
  /\bPINATA_SESSION_NOTICE\b/,
  /\bPINATA_LAUNCH_ID\b/,
  /["'`]PINATA["'`]/,
  /\.PINATA\b/,
  /\bPINATA\s*:/,
  /\bPINATA=/,
  /\$\{?PINATA\b/,
];

const namesSandboxContract = (line: string) => SANDBOX_CONTRACT_NAMES.some((pattern) => pattern.test(line));

const sandboxContractScanned = () => [
  ...shippedLauncherTree(LAUNCHER).filter((file) => !LAUNCHER_SCHEMA.test(launcherPathOf(file))),
  ...[PLATFORM, EXTENSIONS, COMMON, HELPERS]
    .flatMap(sourceFiles)
    .filter(
      (file) => !relative(ROOT, file).split(sep).includes("tests") && !isInside(SANDBOX_CONTRACT)(file),
    ),
];

const sandboxContractHits = (files: string[]) =>
  files.flatMap((file) =>
    readFileSync(file, "utf8")
      .split("\n")
      .map((line, index) => ({ line, at: index + 1 }))
      .filter(({ line }) => namesSandboxContract(line))
      .map(({ at }) => `${relative(ROOT, file)}:${at}`),
  );

const testImportsOfOtherTestFolders = (file: string) => {
  const own = launcherTestFolderOf(file);

  return importsOf(file).filter((target) => {
    const folder = launcherTestFolderOf(target);

    return (
      launcherFolderOf(target) === LAUNCHER_TESTS &&
      own === LAUNCHER_TEST_SUPPORT &&
      folder !== LAUNCHER_TEST_SUPPORT
    );
  });
};

const DEPENDENCIES = Object.keys(
  (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { dependencies: Record<string, string> })
    .dependencies,
);

const isAllowedCommonSpecifier = (file: string) => (specifier: string) => {
  if (specifier.startsWith("node:")) {
    return true;
  }

  if (specifier.startsWith(".")) {
    const target = resolve(dirname(file), specifier);

    return isInside(join(COMMON, commonUnitOf(file)))(target) || target === HELPERS_INDEX;
  }

  return (
    DEPENDENCIES.includes(specifier) ||
    (specifier === "vitest" && relative(COMMON, file).split(sep).includes("tests"))
  );
};

const manifestExtensions = () =>
  (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { pi: { extensions: string[] } }).pi
    .extensions;

describe("architecture", () => {
  it("keeps each extension folder to index.ts, api, core, ui, tests, prompts, agents and its docs", () => {
    const offenders = extensionDirs()
      .flatMap(entriesOf)
      .filter((path) => !EXTENSION_ENTRIES.includes(basename(path)))
      .map((path) => relative(ROOT, path));

    expect(offenders).toEqual([]);
  });

  it("knows every platform folder as a layer", () => {
    const folders = entriesOf(PLATFORM).filter(exists);

    expect(
      folders.filter((folder) => !LAYERS.includes(folder)).map((folder) => relative(ROOT, folder)),
    ).toEqual([]);
  });

  it("reads every TypeScript and JavaScript source file and nothing else", () => {
    const names = ["a.ts", "a.tsx", "a.mts", "a.cts", "a.js", "a.jsx", "a.mjs", "a.cjs", "a.d.ts"];
    const others = ["a.json", "a.md", "a.tsbuildinfo", "a.ts.map", "a.sh", "a.mtsx"];

    expect(names.filter((name) => !isSourceFile(name))).toEqual([]);
    expect(others.filter(isSourceFile)).toEqual([]);
  });

  it("has no src folder anywhere", () => {
    const offenders = CODE_ROOTS.flatMap(foldersIn)
      .filter((dir) => basename(dir) === "src")
      .map((dir) => relative(ROOT, dir));

    expect(offenders).toEqual([]);
  });

  it(`keeps extension and platform layer code at most ${MAX_DEPTH} folders below its own root`, () => {
    const offenders = [...extensionDirs(), ...LAYERS]
      .flatMap((unit) =>
        sourceFiles(unit).filter((file) => relative(unit, file).split(sep).length - 1 > MAX_DEPTH),
      )
      .map((file) => relative(ROOT, file));

    expect(offenders).toEqual([]);
  });

  it("keeps *.test.ts inside a tests/ folder and *.eval.ts inside test/evals/", () => {
    const offenders = allFiles()
      .filter(
        (file) =>
          (file.endsWith(".test.ts") &&
            !relative(ROOT, file).split(sep).includes("tests") &&
            dirname(file) !== TEST) ||
          (file.endsWith(".eval.ts") && !isInside(EVALS)(file)),
      )
      .map((file) => relative(ROOT, file));

    expect(offenders).toEqual([]);
  });

  it("gives every platform layer and test/framework file a basename of its own", () => {
    const names = [...LAYERS, FRAMEWORK]
      .flatMap(sourceFiles)
      .filter((file) => !file.endsWith(".test.ts") && basename(file) !== "index.ts")
      .map((file) => basename(file));

    expect(names.filter((name, index) => names.indexOf(name) !== index)).toEqual([]);
  });

  it("never lets a plugin import another plugin's api, core or ui code", () => {
    const offenders = extensionDirs()
      .filter((extension) => exists(join(extension, "api", "plugins")))
      .flatMap(crossPluginImports);

    expect(offenders).toEqual([]);
  });

  it("relative imports are written in normalised form so the biome path rules cannot be bypassed", () => {
    const offenders = allFiles().flatMap((file) =>
      specifiersOf(file)
        .filter((specifier) => !isNormalised(specifier))
        .map((specifier) => `${relative(ROOT, file)} imports ${specifier}`),
    );

    expect(offenders).toEqual([]);
  });

  it("keeps launcher/ standalone: node built-ins, launcher files, common/<name>/index.ts and helpers/index.ts only, vitest in its tests", () => {
    const offenders = launcherFiles(LAUNCHER).flatMap((file) =>
      allSpecifiersOf(file)
        .filter((specifier) => !isAllowedLauncherSpecifier(file)(specifier))
        .map((specifier) => `${relative(ROOT, file)} imports ${specifier}`),
    );

    expect(offenders).toEqual([]);
  });

  it("keeps common/ to node built-ins, package dependencies, its own unit and helpers/index.ts, vitest in its tests", () => {
    const offenders = sourceFiles(COMMON).flatMap((file) =>
      allSpecifiersOf(file)
        .filter((specifier) => !isAllowedCommonSpecifier(file)(specifier))
        .map((specifier) => `${relative(ROOT, file)} imports ${specifier}`),
    );

    expect(offenders).toEqual([]);
  });

  it("reaches a common/ unit from outside only through its index.ts", () => {
    const offenders = allFiles().flatMap((file) =>
      importsOf(file)
        .filter(
          (target) =>
            isInside(COMMON)(target) &&
            !isInside(join(COMMON, commonUnitOf(target)))(file) &&
            !isCommonIndex(target),
        )
        .map((target) => `${relative(ROOT, file)} imports ${relative(ROOT, target)}`),
    );

    expect(offenders).toEqual([]);
  });

  it("lets only platform/pi-adapter/, test/framework/pi/ and launcher/hostpi/*.mjs reference a pi package", () => {
    const paths = new Set([...allFiles(), ...launcherFiles(LAUNCHER)]);
    const files = Array.from(paths)
      .filter((path) => path !== import.meta.filename)
      .map((path) => ({ path, text: readFileSync(path, "utf8") }));

    expect(piReferences(files)).toEqual([]);
  });

  it("flags a file outside the pi package places that references a pi package", () => {
    const reference = 'createRequire(root).resolve("@earendil-works/pi-ai/providers/all")';
    const files = [
      { path: join(LAUNCHER, "hostpi", "provider-hosts.mjs"), text: reference },
      { path: join(LAUNCHER, "hostpi", "derive.ts"), text: reference },
      {
        path: join(LAUNCHER, "proxy", "helper.mjs"),
        text: `import x from "@earendil-works/pi-coding-agent";`,
      },
      { path: join(LAUNCHER, "hostpi", "nested", "deep.mjs"), text: "import 'typebox';" },
      {
        path: join(LAUNCHER, "cli", "versions.ts"),
        text: 'const PI_PACKAGE = "@earendil-works/pi-coding-agent";',
      },
      { path: join(LAUNCHER, "cli", "late.ts"), text: 'await import("@earendil-works/pi-coding-agent");' },
      {
        path: join(EXTENSIONS, "style", "ui", "panel.tsx"),
        text: 'import { Text } from "@earendil-works/pi-tui";',
      },
      { path: join(TEST, "tools", "load.cjs"), text: 'require("@earendil-works/pi-coding-agent");' },
      { path: join(EXTENSIONS, "style", "core", "a.ts"), text: 'import { Type } from "typebox";' },
      { path: join(FRAMEWORK, "fake-host.ts"), text: 'import type { X } from "@earendil-works/pi-tui";' },
      {
        path: join(ROOT, "platform", "pi-adapter", "runtime", "a.ts"),
        text: 'import { Type } from "typebox";',
      },
      { path: join(FRAMEWORK, "pi", "a.ts"), text: 'import x from "@earendil-works/pi-coding-agent";' },
    ];

    expect(piReferences(files)).toEqual([
      "launcher/hostpi/derive.ts",
      "launcher/proxy/helper.mjs",
      "launcher/hostpi/nested/deep.mjs",
      "launcher/cli/late.ts",
      "extensions/style/ui/panel.tsx",
      "test/tools/load.cjs",
      "extensions/style/core/a.ts",
      "test/framework/fake-host.ts",
    ]);
  });

  it("lets a launcher folder, or a test folder other than its own, reach a launcher folder only through its index.ts, and bin/ only cli/main", () => {
    const offenders = launcherFiles(LAUNCHER).flatMap((file) =>
      importsOf(file)
        .filter(isInside(LAUNCHER))
        .filter(isInnerLauncherImport(file))
        .map((target) => `${relative(ROOT, file)} imports ${relative(ROOT, target)}`),
    );

    expect(offenders).toEqual([]);
  });

  it("keeps the launcher folder graph to exactly the documented edges", () => {
    expect(launcherGraph()).toEqual(LAUNCHER_GRAPH);
  });

  it("places every launcher block in exactly one layer row and points every edge to a lower row", () => {
    const placed = LAUNCHER_ROWS.flat();
    const sideways = Object.entries(LAUNCHER_GRAPH).flatMap(([from, targets]) =>
      targets.filter((to) => launcherRowOf(to) <= launcherRowOf(from)).map((to) => `${from} -> ${to}`),
    );

    expect([...placed].sort()).toEqual(Object.keys(LAUNCHER_GRAPH).sort());
    expect(new Set(placed).size).toBe(placed.length);
    expect(sideways).toEqual([]);
  });

  it("imports in shipped launcher code only by a plain string literal, outside launcher/hostpi/*.mjs", () => {
    const offenders = shippedLauncherFiles()
      .filter((file) => !isLauncherPiAsset(file))
      .flatMap(nonLiteralImports);

    expect(offenders).toEqual([]);
    expect(shippedLauncherFiles().filter(isLauncherPiAsset).flatMap(nonLiteralImports)).not.toEqual([]);
  });

  it("reads import specifiers in any quote and flags an import whose argument is not a plain string literal", () => {
    const literal = "await import(`../vm/index.ts`);\nimport x from `../vm/index.ts`;";

    expect(specifiersIn(literal)).toEqual(["../vm/index.ts", "../vm/index.ts"]);
    expect(nonLiteralImportLines(literal)).toEqual([]);
    expect(
      nonLiteralImportLines("const a = 1;\nawait import(`../vm/` + name);\nawait import(target);"),
    ).toEqual([2, 3]);
  });

  it("keeps the cli node graph to exactly the documented edges", () => {
    expect(cliGraph()).toEqual(CLI_GRAPH);
  });

  it("reaches each index-only cli/ node from the rest of shipped launcher code only through its index.ts", () => {
    const offenders = CLI_INDEX_ONLY.flatMap((node) => {
      const dir = join(CLI, node);

      return shippedLauncherFiles()
        .filter((file) => !isInside(dir)(file))
        .flatMap((file) =>
          importsOf(file)
            .filter((target) => isInside(dir)(target) && target !== join(dir, "index.ts"))
            .map((target) => `${repoPathOf(file)} imports ${repoPathOf(target)}`),
        );
    });

    expect(offenders).toEqual([]);
  });

  it("keeps each cli/ node with its own block list to those launcher blocks", () => {
    const offenders = Object.entries(CLI_NODE_BLOCKS).flatMap(([node, blocks]) => {
      const dir = join(CLI, node);

      return shippedLauncherFiles()
        .filter(isInside(dir))
        .flatMap((file) =>
          importsOf(file)
            .filter(isInside(LAUNCHER))
            .filter((target) => !isInside(dir)(target) && !blocks.includes(launcherFolderOf(target)))
            .map((target) => `${repoPathOf(file)} imports ${repoPathOf(target)}`),
        );
    });

    expect(offenders).toEqual([]);
  });

  it("never suppresses the import rules or the lint plugins", () => {
    expect(lintSuppressions(allFiles().filter((file) => file !== import.meta.filename))).toEqual([]);
  });

  it("recognises a suppression that covers the import rules or a plugin, not one of another rule", () => {
    const caught = [
      "// biome-ignore lint: reason",
      "// biome-ignore lint/plugin: reason",
      "// biome-ignore lint/plugin/launcher-vm: reason",
      "// biome-ignore-all lint/style: reason",
      "/* biome-ignore-start lint/style/noRestrictedImports: reason */",
    ];

    expect(caught.filter((sample) => !LINT_SUPPRESSION.test(sample))).toEqual([]);
    expect(LINT_SUPPRESSION.test("// biome-ignore lint/suspicious/noTemplateCurlyInString: reason")).toBe(
      false,
    );
    expect(LINT_SUPPRESSION.test("// biome-ignore lint/style/useConst: reason")).toBe(false);
  });

  it("lints launcher imports with exactly the biome.json overrides LAUNCHER_GRAPH and CLI_GRAPH imply", () => {
    const linted = biomeConfig().overrides.filter(
      (override) =>
        override.linter?.rules?.style?.noRestrictedImports !== undefined &&
        override.includes.some((glob) => LAUNCHER_LINT_INCLUDES.test(glob)),
    );

    expect(linted).toEqual(launcherLintOverrides());
  });

  it(`keeps Colima knowledge in shipped code inside launcher/${VM_FOLDER}/, apart from the schema text users read and the protected ${VM_KNOWLEDGE_ALLOWED.token} credential directory`, () => {
    const scanned = vmKnowledgeScanned();
    const stale = VM_KNOWLEDGE_ALLOWED.files.filter(
      (path) => !readFileSync(join(LAUNCHER, path), "utf8").includes(VM_KNOWLEDGE_ALLOWED.token),
    );

    expect(scanned.map(repoPathOf)).toEqual(
      expect.arrayContaining([
        "launcher/image/Dockerfile",
        "launcher/cli/main.ts",
        "common/session-prune/index.ts",
        "platform/shared/index.ts",
        "extensions/update-notice/api/plugin.ts",
      ]),
    );
    expect(vmKnowledgeHits(scanned)).toEqual([]);
    expect(stale).toEqual([]);
  });

  it("recognises Colima knowledge by its names, not by any word that holds lima", () => {
    const caught = ["colima", "Colima", "limactl", "lima.yaml", "host.lima.internal"];

    expect(caught.filter((sample) => !VM_KNOWLEDGE.test(sample))).toEqual([]);
    expect(VM_KNOWLEDGE.test("pullImage")).toBe(false);
  });

  it(`keeps Docker Engine API knowledge in shipped launcher code inside launcher/${ENGINE_FOLDER}/`, () => {
    const scanned = engineApiScanned();

    expect(scanned.map(launcherPathOf)).toEqual(
      expect.arrayContaining(["image/Dockerfile", "image/entrypoint.sh", "container/spec.ts", "cli/main.ts"]),
    );
    expect(engineApiHits(scanned)).toEqual([]);
  });

  it("recognises Docker Engine API knowledge by its fields, paths and labels, not by plain words", () => {
    const caught = [
      "HostConfig: {",
      'NetworkMode: "container:abc",',
      '"/containers/create"',
      "`/images/abc/json`",
      '"/_ping"',
      '"com.docker.compose.project"',
    ];

    expect(caught.filter((sample) => !ENGINE_API.test(sample))).toEqual([]);
    expect(ENGINE_API.test("const containers = images.map(build);")).toBe(false);
    expect(ENGINE_API.test('"image/build.ts"')).toBe(false);
  });

  it("names the sandbox contract's variables only in common/sandbox-contract/", () => {
    const scanned = sandboxContractScanned();

    expect(scanned.map(repoPathOf)).toEqual(
      expect.arrayContaining([
        "launcher/cli/core/launch.ts",
        "launcher/image/entrypoint.sh",
        "launcher/image/Dockerfile",
        "launcher/hostpi/provider-hosts.mjs",
        "launcher/bin/pinata.js",
        "extensions/update-notice/api/plugin.ts",
      ]),
    );
    expect(sandboxContractHits(scanned)).toEqual([]);
  });

  it("recognises the sandbox contract's names, not other PINATA text", () => {
    const caught = [
      'PINATA: "1",',
      "env.PINATA",
      "PINATA_SESSION_NOTICE",
      '["PINATA=1"]',
      'if [ -n "$PINATA_LAUNCH_ID" ]; then',
      `test -n "\${PINATA:-}"`,
    ];

    expect(caught.filter((sample) => !namesSandboxContract(sample))).toEqual([]);
    expect(namesSandboxContract('const PREAMBLE_PREFIX = "PINATA ";')).toBe(false);
    expect(namesSandboxContract("PINATA_STATUS: GUEST_PATHS.statusFile,")).toBe(false);
    expect(namesSandboxContract(`node "$forwarder" "$PINATA_SERVICES_HOST" \${PINATA_SERVICE_PORTS}`)).toBe(
      false,
    );
  });

  it("never lets shipped launcher code import launcher/tests/", () => {
    const offenders = shippedLauncherFiles().flatMap((file) =>
      importsOf(file)
        .filter((target) => launcherFolderOf(target) === LAUNCHER_TESTS)
        .map((target) => `${relative(ROOT, file)} imports ${relative(ROOT, target)}`),
    );

    expect(offenders).toEqual([]);
  });

  it("keeps launcher/tests/support/ free of imports from the per-folder test suites", () => {
    const offenders = launcherFiles(join(LAUNCHER, LAUNCHER_TESTS)).flatMap((file) =>
      testImportsOfOtherTestFolders(file).map(
        (target) => `${relative(ROOT, file)} imports ${relative(ROOT, target)}`,
      ),
    );

    expect(offenders).toEqual([]);
  });

  it("lists exactly the extension entry files in package.json pi.extensions", () => {
    const entries = extensionDirs().map((extension) => `./${relative(ROOT, join(extension, "index.ts"))}`);

    expect([...manifestExtensions()].sort()).toEqual(entries.sort());
    expect(entries).toHaveLength(16);
    expect(entries.filter((entry) => !/^\.\/extensions\/[a-z-]+\/index\.ts$/.test(entry))).toEqual([]);
  });

  it("keeps each extension index.ts to re-exports from ./api/", () => {
    const offenders = extensionDirs()
      .map((extension) => join(extension, "index.ts"))
      .filter((file) => {
        const statements = readFileSync(file, "utf8")
          .replace(/\/\*[\s\S]*?\*\//g, "")
          .split(";")
          .map((statement) => statement.trim())
          .filter((statement) => statement !== "");

        return (
          statements.length === 0 ||
          !statements.every((statement) => /^export\s[^;]*\sfrom\s+"\.\/api\/[^"]+"$/.test(statement))
        );
      })
      .map((file) => relative(ROOT, file));

    expect(offenders).toEqual([]);
  });
});

const DOCS = ["README.md", "ARCHITECTURE.md"];
const folderNames = () => extensionDirs().map((dir) => basename(dir));

const upperSnakeOf = (name: string) => name.toUpperCase().replaceAll("-", "_");

const namePatterns = (name: string, end = "(?![a-z-])") => [
  new RegExp(`pi-${name}${end}`),
  new RegExp(`["'\`]${name}:`),
  new RegExp(`\\}${name}`),
  new RegExp(`\\bPI_${upperSnakeOf(name)}_`),
];

const shippedFiles = (dir: string): string[] =>
  entriesOf(dir).flatMap((path) => {
    if (exists(path)) {
      return basename(path) === "tests" ? [] : shippedFiles(path);
    }

    return DOCS.includes(basename(path)) ? [] : [path];
  });

const nameHits = (files: string[], names: string[]) =>
  files.flatMap((file) => {
    const lines = readFileSync(file, "utf8").split("\n");
    const path = relative(ROOT, file).split(sep).join(posix.sep);

    return names.flatMap((name) => {
      const patterns = namePatterns(name);

      return lines
        .map((line, index) => ({ line, at: index + 1 }))
        .filter(({ line }) => patterns.some((pattern) => pattern.test(line)))
        .map(({ at }) => ({ file: path, at, name }));
    });
  });

const LAUNCHER_EXTENSION_NAMES_FILE = "config/write-back-table.ts";

const LAUNCHER_EXTENSION_KEYS = [/\bchangelogSeen\b/];

const launcherNamePatterns = (names: string[]) => [
  ...names.flatMap((name) => namePatterns(name, "\\b")),
  ...LAUNCHER_EXTENSION_KEYS,
];

const launcherExtensionNameHits = (files: string[], names: string[]) => {
  const patterns = launcherNamePatterns(names);

  return files.flatMap((file) =>
    readFileSync(file, "utf8")
      .split("\n")
      .map((line, index) => ({ line, at: index + 1 }))
      .filter(({ line }) => patterns.some((pattern) => pattern.test(line)))
      .map(({ at }) => `launcher/${launcherPathOf(file)}:${at}`),
  );
};

const launcherExtensionNameScanned = () =>
  shippedLauncherTree(LAUNCHER).filter((file) => {
    const path = launcherPathOf(file);

    return path !== LAUNCHER_EXTENSION_NAMES_FILE && !LAUNCHER_SCHEMA.test(path);
  });

const extensionVariablePattern = (names: string[]) =>
  new RegExp(`\\bPI_(?:${names.map(upperSnakeOf).join("|")})_`, "g");

const extensionVariableHits = (files: string[], names: string[]) => {
  const pattern = extensionVariablePattern(names);

  return files.flatMap((file) =>
    readFileSync(file, "utf8")
      .split("\n")
      .map((line, index) => ({ line, at: index + 1 }))
      .filter(({ line }) => [...line.matchAll(pattern)].length > 0)
      .map(({ at }) => `${repoPathOf(file)}:${at}`),
  );
};

const extensionVariableScanned = () => [
  ...shippedLauncherTree(LAUNCHER).filter((file) => !LAUNCHER_SCHEMA.test(launcherPathOf(file))),
  ...[PLATFORM, COMMON, HELPERS]
    .flatMap(sourceFiles)
    .filter(
      (file) => !relative(ROOT, file).split(sep).includes("tests") && !isInside(SANDBOX_CONTRACT)(file),
    ),
];

describe("extension independence", () => {
  it("names an extension's PI_<EXTENSION>_ variables in launcher, platform and common code only in common/sandbox-contract/", () => {
    const scanned = extensionVariableScanned();

    expect(scanned.map(repoPathOf)).toEqual(
      expect.arrayContaining([
        "launcher/cli/core/launch.ts",
        "launcher/image/entrypoint.sh",
        "platform/shared/index.ts",
      ]),
    );
    expect(extensionVariableHits(scanned, folderNames())).toEqual([]);
    expect(extensionVariableHits(sourceFiles(SANDBOX_CONTRACT), folderNames())).not.toEqual([]);
  });

  it("lists every extension, and only those, in the extension-variable lint plugin", () => {
    const plugin = readFileSync(join(TEST, "lint", "extension-variables.grit"), "utf8");
    const alternations = [...plugin.matchAll(/PI_\(\?:((?:[A-Z_]+\|)+[A-Z_]+)\)_/g)].map((match) => match[1]);

    expect(alternations).toEqual([[...folderNames()].sort().map(upperSnakeOf).join("|")]);
  });

  it("recognises an extension's variable, not pi's or the sandbox contract's own", () => {
    const pattern = extensionVariablePattern(["prune", "subagents", "update-notice"]);
    const matches = (sample: string) => [...sample.matchAll(pattern)].length > 0;

    expect(
      ['"PI_PRUNE_SIDE"', "env.PI_SUBAGENTS_USER_SCOPE", `\`\${x}PI_UPDATE_NOTICE_JSON\``].filter(
        (sample) => !matches(sample),
      ),
    ).toEqual([]);
    expect(["PI_CODING_AGENT_SESSION_DIR", "PI_TELEMETRY", "PINATA_LAUNCH_ID"].filter(matches)).toEqual([]);
  });

  it("never lets an extension import common/sandbox-contract/", () => {
    const offenders = extensionDirs()
      .flatMap(sourceFiles)
      .flatMap((file) =>
        importsOf(file)
          .filter((target) => target === SANDBOX_CONTRACT || isInside(SANDBOX_CONTRACT)(target))
          .map((target) => `${repoPathOf(file)} imports ${repoPathOf(target)}`),
      );

    expect(offenders).toEqual([]);
  });

  it("never lets an extension name another extension", () => {
    const names = folderNames();

    const hits = extensionDirs().flatMap((dir) =>
      nameHits(
        shippedFiles(dir),
        names.filter((name) => name !== basename(dir)),
      ),
    );

    expect(hits.map((hit) => `${hit.file}:${hit.at} names ${hit.name}`)).toEqual([]);
  });

  it("keeps platform code free of extension names", () => {
    const hits = nameHits(shippedFiles(PLATFORM), folderNames());

    const channels = sourceFiles(join(PLATFORM, "shared", "channels")).flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(/export const \w+_CHANNEL = "([^"]*)"/g)].map(
        (match) => match[1],
      ),
    );

    expect(hits.map((hit) => `${hit.file}:${hit.at} names ${hit.name}`)).toEqual([]);
    expect(channels.length).toBeGreaterThan(0);
    expect(channels.filter((channel) => !channel.startsWith("pi:"))).toEqual([]);
  });

  it(`keeps extension names in shipped launcher code to the write-back allowlist launcher/${LAUNCHER_EXTENSION_NAMES_FILE} and the schema text it pins`, () => {
    const scanned = launcherExtensionNameScanned();

    expect(scanned.map(launcherPathOf)).toEqual(
      expect.arrayContaining(["provision/render.ts", "cli/core/launch.ts", "image/Dockerfile"]),
    );
    expect(launcherExtensionNameHits(scanned, folderNames())).toEqual([]);
    expect(
      launcherExtensionNameHits([join(LAUNCHER, LAUNCHER_EXTENSION_NAMES_FILE)], folderNames()),
    ).not.toEqual([]);
  });

  it("lists every extension, and only those, in each name alternation of the launcher extension-name lint plugin", () => {
    const plugin = readFileSync(join(TEST, "lint", "launcher-extension-names.grit"), "utf8");
    const alternations = [...plugin.matchAll(/\(\?:((?:[a-z-]+\|)+[a-z-]+)\)/g)].map((match) => match[1]);

    expect(alternations).toEqual(Array(3).fill([...folderNames()].sort().join("|")));
  });

  it("recognises an extension name in launcher code followed by a dash or dot, not inside a longer word", () => {
    const patterns = launcherNamePatterns(["subagents", "prune"]);
    const matches = (sample: string) => patterns.some((pattern) => pattern.test(sample));

    expect(
      ["pi-subagents-knowledge.md", '"pi-prune.json"', "}prune", "x.changelogSeen"].filter(
        (sample) => !matches(sample),
      ),
    ).toEqual([]);
    expect(matches("pi-pruned")).toBe(false);
  });

  it("names every extension pi-<folder>", async () => {
    const namespaces = await Promise.all(
      extensionDirs().map(async (dir) => {
        const entry = await import(join(dir, "index.ts"));

        return [basename(dir), entry.default.options.namespace];
      }),
    );

    expect(namespaces.filter(([name, namespace]) => namespace !== `pi-${name}`)).toEqual([]);
  });
});

const HELPERS_TESTS = join(HELPERS, "tests");
const PRODUCT_WORDS = /pinata|\bpi\b|\.pi\/|sandbox|session|agent|launcher|extension|colima|docker/i;
const HELPER_EXPORTS = /export\s*\{([^}]*)\}\s*from/g;
const TOP_LEVEL_DECLARATION =
  /^(?:export\s+)?(?:declare\s+)?(?:const|let|var|(?:async\s+)?function\*?|class)\s+([A-Za-z_$][\w$]*)/;

const isAllowedHelpersSpecifier = (file: string) => (specifier: string) => {
  if (specifier.startsWith("node:")) {
    return true;
  }

  if (specifier.startsWith(".")) {
    const target = resolve(dirname(file), specifier);

    return isInside(HELPERS)(target) && (isInside(HELPERS_TESTS)(file) || !isInside(HELPERS_TESTS)(target));
  }

  return specifier === "vitest" && isInside(HELPERS_TESTS)(file);
};

const shippedHelperFiles = () => sourceFiles(HELPERS).filter((file) => !isInside(HELPERS_TESTS)(file));

const helperNamesIn = (text: string) =>
  [...text.matchAll(HELPER_EXPORTS)]
    .flatMap((match) => (match[1] ?? "").split(","))
    .map((name) => name.trim())
    .filter((name) => name !== "" && !name.startsWith("type "));

const topLevelNameOf = (line: string) => TOP_LEVEL_DECLARATION.exec(line)?.[1];

const helperShadows = (files: string[], names: string[]) =>
  files.flatMap((file) =>
    readFileSync(file, "utf8")
      .split("\n")
      .map((line, index) => ({ name: topLevelNameOf(line), at: index + 1 }))
      .filter(({ name }) => name !== undefined && names.includes(name))
      .map(({ name, at }) => `${repoPathOf(file)}:${at} declares ${name}`),
  );

describe("helpers", () => {
  it("keeps helpers/ to node built-ins and its own files, vitest in its tests", () => {
    const offenders = sourceFiles(HELPERS).flatMap((file) =>
      allSpecifiersOf(file)
        .filter((specifier) => !isAllowedHelpersSpecifier(file)(specifier))
        .map((specifier) => `${repoPathOf(file)} imports ${specifier}`),
    );

    expect(offenders).toEqual([]);
  });

  it("reaches helpers/ from outside only through helpers/index.ts", () => {
    const offenders = allFiles()
      .filter((file) => !isInside(HELPERS)(file))
      .flatMap((file) =>
        importsOf(file)
          .filter((target) => isInside(HELPERS)(target) && target !== HELPERS_INDEX)
          .map((target) => `${repoPathOf(file)} imports ${repoPathOf(target)}`),
      );

    expect(offenders).toEqual([]);
  });

  it("keeps product words out of helpers/ code", () => {
    const offenders = shippedHelperFiles()
      .filter((file) => PRODUCT_WORDS.test(readFileSync(file, "utf8")))
      .map(repoPathOf);

    expect(shippedHelperFiles().length).toBeGreaterThan(0);
    expect(offenders).toEqual([]);
  });

  it("lets no top-level function or const outside helpers/ take the name of a helpers/ export", () => {
    const names = helperNamesIn(readFileSync(HELPERS_INDEX, "utf8"));
    const files = allFiles().filter((file) => !isInside(HELPERS)(file));

    expect(names).toEqual(expect.arrayContaining(["errorMessage", "isPlainObject"]));
    expect(helperShadows(files, names)).toEqual([]);
  });

  it("recognises a top-level declaration, not a nested one or a type", () => {
    const declared = [
      "export const errorMessage = (error: unknown) => String(error);",
      "const errorMessage = 1;",
      "export async function errorMessage() {}",
      "function errorMessage() {}",
      "let errorMessage;",
    ];

    expect(declared.map(topLevelNameOf)).toEqual(Array(5).fill("errorMessage"));
    expect(
      ["  const errorMessage = 1;", "type errorMessage = string;", "export { errorMessage };"].map(
        topLevelNameOf,
      ),
    ).toEqual([undefined, undefined, undefined]);
    expect(helperNamesIn('export { a, type B, c } from "./a.ts";\nexport { d } from "./d.ts";')).toEqual([
      "a",
      "c",
      "d",
    ]);
  });
});
