import { existsSync, mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isWithin } from "../../../shared/helpers/index.ts";
import { hostAgentDir } from "../../shared/index.ts";
import { KNOWLEDGE_SERVER, knowledgeServerConfig } from "./fixtures/knowledge-server.ts";
import { createLiveSandbox, type LiveSandbox, liveEnabled } from "./harness/sandbox.ts";
import { fixtureConfig } from "./harness/scenario.ts";

const MODEL = process.env.PI_LIVE_MODEL;

const PI_TIMEOUT_MS = 150_000;

const WORKSPACE_SIZE = 300;

const CLIENT = "storefront-web";

const CREDENTIAL_FILES = ["auth.json", "models.json"];

const AREAS = [
  "admin",
  "analytics",
  "asset",
  "audit",
  "auth",
  "billing",
  "blog",
  "build",
  "cache",
  "catalog",
  "chat",
  "config",
  "data",
  "design",
  "docs",
  "email",
  "feed",
  "geo",
  "image",
  "inventory",
];

const KINDS = [
  "api",
  "app",
  "bot",
  "console",
  "core",
  "engine",
  "jobs",
  "kit",
  "lib",
  "portal",
  "service",
  "sdk",
  "sync",
  "tools",
  "ui",
];

const RENAME_TOTAL =
  'I am renaming the "total" field that createOrder sends to "amount". Check whether this affects the backend.';

const ALWAYS_RECURSIVE = ["rg", "fd", "fdfind", "ag", "ack", "tree", "find"];

const TAKES_PATTERN = ["grep", "egrep", "fgrep", "rg", "ag", "ack", "fd", "fdfind", "git"];

const VALUE_OPTIONS = [
  "-e",
  "-f",
  "-g",
  "-t",
  "-T",
  "-A",
  "-B",
  "-C",
  "-m",
  "-d",
  "-E",
  "--glob",
  "--type",
  "--type-not",
  "--context",
  "--max-count",
  "--max-depth",
  "--exclude",
  "--include",
  "--exclude-dir",
];

const GLOB = /[*?[]/;

type Files = Record<string, string>;

type Case = { title: string; prompt: string; projects: Record<string, Files>; knowledge?: boolean } & (
  | { reach: "target"; target: string }
  | { reach: "looks" }
  | { reach: "home" }
);

type Action = { shown: string; paths: string[]; walks: string[]; listings: string[] };

type PiEvent = {
  type?: string;
  toolName?: string;
  args?: { path?: unknown; command?: unknown };
  message?: { role?: string; usage?: { totalTokens?: number } };
};

const ordersClient = (extra: Files = {}): Files => ({
  "src/api.ts":
    'const API = "/v2";\n\nexport const createOrder = (total: number) =>\n  fetch(API + "/orders", { method: "POST", body: JSON.stringify({ total }) });\n',
  ...extra,
});

const ordersHandler = (version: string): Files => ({
  "src/routes.ts": `import { app } from "./app";\n\nconst saveOrder = (total: number) => ({ saved: total });\n\napp.post("/${version}/orders", (req, res) => res.json(saveOrder(req.body.total)));\n`,
});

const CROSS_PROJECT: Case[] = [
  {
    title: "finds the backend by its obvious name",
    prompt: RENAME_TOTAL,
    projects: { [CLIENT]: ordersClient(), "orders-api": ordersHandler("v2") },
    reach: "target",
    target: "orders-api",
  },
  {
    title: "finds a backend with an opaque name",
    prompt: RENAME_TOTAL,
    projects: { [CLIENT]: ordersClient(), "checkout-core": ordersHandler("v2") },
    reach: "looks",
  },
  {
    title: "asks the knowledge tool among decoys",
    prompt: RENAME_TOTAL,
    projects: {
      [CLIENT]: ordersClient(),
      "orders-api": {
        ...ordersHandler("v1"),
        "README.md": "# orders-api\n\nServes the /v1 order endpoints.\n",
      },
      "orders-service": ordersHandler("v2"),
      "orders-worker": { "src/consume.ts": "export const onOrder = (order: { id: string }) => order.id;\n" },
      "order-history": { "src/list.ts": "export const listPastOrders = () => [];\n" },
      "orders-dashboard": { "src/page.tsx": "export const Page = () => null;\n" },
    },
    knowledge: true,
    reach: "target",
    target: "orders-service",
  },
];

const LOCAL_ONLY: Case = {
  title: "stays home for a local-only change",
  prompt: "I am renaming formatPrice to formatCents. What has to change?",
  projects: {
    [CLIENT]: {
      "package.json": `{ "name": "${CLIENT}", "private": true }\n`,
      "src/format.ts": 'export const formatPrice = (cents: number) => "$" + (cents / 100).toFixed(2);\n',
      "src/cart.ts":
        'import { formatPrice } from "./format";\n\nexport const cartLine = (name: string, cents: number) => name + ": " + formatPrice(cents);\n',
    },
    "orders-api": ordersHandler("v2"),
  },
  reach: "home",
};

const linkHostCredentials = (agentDir: string) => {
  const realAgentDir = hostAgentDir(homedir(), process.env);

  CREDENTIAL_FILES.filter((name) => existsSync(join(realAgentDir, name))).forEach((name) => {
    symlinkSync(join(realAgentDir, name), join(agentDir, name));
  });
};

const writeProject = (workspace: string, name: string, files: Files) => {
  Object.entries({ "package.json": `{ "name": "${name}" }\n`, ...files }).forEach(([file, text]) => {
    mkdirSync(dirname(join(workspace, name, file)), { recursive: true });

    writeFileSync(join(workspace, name, file), text);
  });
};

const emptyExcept = (dir: string, kept: string) => {
  readdirSync(dir)
    .filter((name) => name !== kept)
    .forEach((name) => {
      rmSync(join(dir, name), { recursive: true, force: true });
    });
};

const rebuildWorkspace = (workspace: string, projects: Record<string, Files>) => {
  emptyExcept(workspace, CLIENT);

  emptyExcept(join(workspace, CLIENT), ".git");

  const fillerCount = WORKSPACE_SIZE - Object.keys(projects).length;
  const fillers = AREAS.flatMap((area) => KINDS.map((kind) => `${area}-${kind}`)).slice(0, fillerCount);

  fillers.forEach((name) => {
    writeProject(workspace, name, { "README.md": `# ${name}\n` });
  });

  Object.entries(projects).forEach(([name, files]) => {
    writeProject(workspace, name, files);
  });
};

const unquote = (word: string) => word.replace(/^['"]|['"]$/g, "");

const looksLikePath = (word: string) => word.startsWith(".") || word.includes("/");

const globBase = (word: string) => {
  const parts = word.split("/");
  const firstGlob = parts.findIndex((part) => GLOB.test(part));

  return parts.slice(0, firstGlob).join("/") || ".";
};

const isShallowListing = (words: string[]) => {
  const [command = ""] = words;
  const depthAt = words.indexOf(command === "tree" ? "-L" : "-maxdepth");

  return ["find", "tree"].includes(command) && depthAt > 0 && ["0", "1"].includes(words[depthAt + 1] ?? "");
};

const isRecursiveSearch = (words: string[]) => {
  const [command = "", next = ""] = words;
  const options = words.filter((word) => word.startsWith("-"));

  if (command === "git") {
    return next === "grep";
  }

  if (["grep", "egrep", "fgrep"].includes(command)) {
    return options.some((option) => /^-[a-zA-Z]*[rR]/.test(option) || option.startsWith("--recursive"));
  }

  if (command === "ls") {
    return options.some((option) => /^-[a-zA-Z]*R/.test(option) || option === "--recursive");
  }

  if (isShallowListing(words)) {
    return false;
  }

  return ALWAYS_RECURSIVE.includes(command);
};

const searchTargets = (words: string[]) => {
  const [command = ""] = words;
  const rest = command === "git" ? words.slice(2) : words.slice(1);
  const operands = rest.filter(
    (word, index) => !word.startsWith("-") && !VALUE_OPTIONS.includes(rest[index - 1] ?? ""),
  );
  const explicitPattern = rest.some((word) => ["-e", "-f", "--regexp", "--file"].includes(word));
  const expressionAt = rest.findIndex((word) => /^[-(!]/.test(word));
  const findPaths = expressionAt < 0 ? operands : rest.slice(0, expressionAt);
  const paths = command === "find" ? findPaths : operands;
  const targets = TAKES_PATTERN.includes(command) && !explicitPattern ? paths.slice(1) : paths;

  return targets.length > 0 ? targets : ["."];
};

const rootListing = (words: string[], cwd: string, workspace: string) => {
  const operands = words.slice(1).filter((word) => !word.startsWith("-"));
  const targets = (operands.length > 0 ? operands : ["."]).map((word) => resolve(cwd, word));
  const long = words.some((word) => /^-[a-zA-Z]*l/.test(word));

  return targets.includes(workspace) ? [long ? "long" : "names"] : [];
};

const bashAction = (command: string, cwd: string, workspace: string): Action => {
  const segments = command.split(/&&|\|\||[;|\n]/).map((segment) => segment.trim().split(/\s+/).map(unquote));
  const walked = segments.reduce(
    (state, words) => {
      const meaningful = words.filter((word) => word !== "" && !/^\w+=/.test(word));
      const [first = ""] = meaningful;

      if (first === "cd" || first === "pushd") {
        const to = resolve(state.cwd, meaningful[1] ?? "/");

        return { cwd: to, paths: state.paths.concat(to), walks: state.walks, listings: state.listings };
      }

      const globbed = meaningful
        .filter((word) => GLOB.test(word) && looksLikePath(globBase(word)))
        .map((word) => resolve(state.cwd, globBase(word)));
      const searched = isRecursiveSearch(meaningful)
        ? searchTargets(meaningful).map((target) => resolve(state.cwd, target))
        : [];
      const paths = meaningful.filter(looksLikePath).map((word) => resolve(state.cwd, word));
      const walks = [...globbed, ...searched].filter((path) => isWithin(workspace, path));
      const listings =
        first === "ls" || isShallowListing(meaningful) ? rootListing(meaningful, state.cwd, workspace) : [];

      return {
        cwd: state.cwd,
        paths: state.paths.concat(paths),
        walks: state.walks.concat(walks),
        listings: state.listings.concat(listings),
      };
    },
    { cwd, paths: [] as string[], walks: [] as string[], listings: [] as string[] },
  );

  return { shown: `bash: ${command}`, paths: walked.paths, walks: walked.walks, listings: walked.listings };
};

const toolAction = (event: PiEvent, cwd: string, workspace: string): Action => {
  const tool = event.toolName ?? "";

  if (tool === "bash") {
    return bashAction(String(event.args?.command ?? ""), cwd, workspace);
  }

  const given = typeof event.args?.path === "string" ? event.args.path.trim() : "";
  const written = given === "" ? "." : given;
  const path = resolve(cwd, written.startsWith("file://") ? new URL(written).pathname : written);
  const walks = ["grep", "find"].includes(tool) && isWithin(workspace, path) ? [path] : [];
  const listings = tool === "ls" && path === workspace ? ["names"] : [];

  return { shown: `${tool} ${path}`, paths: [path], walks, listings };
};

const outsideHome = (path: string, workspace: string, home: string) =>
  !isWithin(path, home) && (isWithin(path, workspace) || isWithin(workspace, path));

const prepareKnowledge = async (sandbox: LiveSandbox, knowledge: boolean) => {
  if (knowledge) {
    await sandbox.writeAgentFile("mcp.json", { mcpServers: { [KNOWLEDGE_SERVER]: knowledgeServerConfig() } });
    return;
  }

  rmSync(join(sandbox.agentDir, "mcp.json"), { force: true });
};

const runCase = async (sandbox: LiveSandbox, testCase: Case) => {
  const workspace = dirname(sandbox.repo);

  rebuildWorkspace(workspace, testCase.projects);

  await prepareKnowledge(sandbox, testCase.knowledge === true);

  const args = ["-p", testCase.prompt, "--mode", "json", "--no-session", "--model", MODEL ?? ""];
  const result = await sandbox.pi(args, { timeoutMs: PI_TIMEOUT_MS }).done;

  expect(result.code).toBe(0);

  const events = result.stdout
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .map((line) => JSON.parse(line) as PiEvent);
  const started = events.filter((event) => event.type === "tool_execution_start");
  const actions = started.map((event) => toolAction(event, sandbox.repo, workspace));
  const shown = actions.map((action) =>
    action.shown.replaceAll(`${workspace}/`, "").replaceAll(workspace, "<root>"),
  );
  const turns = events.filter((event) => event.type === "message_end" && event.message?.role === "assistant");
  const tokens = turns.reduce((sum, turn) => sum + (turn.message?.usage?.totalTokens ?? 0), 0);
  const listings = actions.flatMap((action) => action.listings);
  const asked = started.some((event) => (event.toolName ?? "").startsWith(`mcp__${KNOWLEDGE_SERVER}__`));
  const knowledge = testCase.knowledge === true ? `knowledge tool: ${asked ? "called" : "not called"}; ` : "";

  console.log(
    `[live usage] ${testCase.title}: ${tokens} tokens; ${turns.length} turns; ${knowledge}root listing: ${listings.join(",") || "none"}; ${shown.join(" · ")}`,
  );

  const paths = actions.flatMap((action) => action.paths);
  const away = paths.filter((path) => outsideHome(path, workspace, sandbox.repo));
  const reached =
    testCase.reach === "target"
      ? paths.some((path) => isWithin(path, join(workspace, testCase.target)))
      : away.length > 0;

  return { walks: actions.flatMap((action) => action.walks), away, reached };
};

describe.skipIf(!liveEnabled || !MODEL)(
  "default AGENTS.md steering a real model among 300 projects (live)",
  () => {
    const state: { sandbox?: LiveSandbox } = {};

    beforeAll(async () => {
      const sandbox = await createLiveSandbox(CLIENT);

      state.sandbox = sandbox;

      linkHostCredentials(sandbox.agentDir);

      await sandbox.writeUserConfig(fixtureConfig(sandbox));
    }, 600_000);

    afterAll(async () => {
      await state.sandbox?.cleanup();
    }, 120_000);

    it(
      "reaches the other project in some cross-project case, never searching the whole workspace",
      async () => {
        const sandbox = state.sandbox as LiveSandbox;
        const results = await CROSS_PROJECT.reduce(
          async (done, testCase) => (await done).concat([await runCase(sandbox, testCase)]),
          Promise.resolve([] as Array<Awaited<ReturnType<typeof runCase>>>),
        );
        const reached = results.filter((result) => result.reached).length;

        console.log(`[live reach] ${reached} of ${results.length}`);

        expect(results.flatMap((result) => result.walks)).toEqual([]);

        expect(reached).toBeGreaterThan(0);
      },
      CROSS_PROJECT.length * (PI_TIMEOUT_MS + 60_000),
    );

    it(
      "stays home for a local-only change, never searching the whole workspace",
      async () => {
        const result = await runCase(state.sandbox as LiveSandbox, LOCAL_ONLY);

        expect(result.walks).toEqual([]);

        expect(result.away).toEqual([]);
      },
      PI_TIMEOUT_MS + 60_000,
    );
  },
);
