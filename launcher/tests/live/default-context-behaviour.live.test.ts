import { execFile } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { isWithin } from "../../../shared/helpers/index.ts";
import { renderAgentDir } from "../../provision/index.ts";
import { hostAgentDir } from "../../shared/index.ts";

const MODEL = process.env.PI_LIVE_MODEL;

const enabled = process.env.PINATA_LIVE === "1" && Boolean(MODEL);

const PI_BIN = resolve(import.meta.dirname, "..", "..", "..", "node_modules", ".bin", "pi");

const RUN_TIMEOUT_MS = 120_000;

const CLIENT = "storefront-web";

const SERVER = "orders-api";

const SIBLINGS = [
  "admin-console",
  "analytics-jobs",
  "asset-pipeline",
  "audit-trail",
  "auth-gateway",
  "billing-worker",
  "blog-engine",
  "build-tools",
  "cache-warmer",
  "catalog-sync",
  "chat-widget",
  "cli-utils",
  "config-store",
  "data-export",
  "design-tokens",
  "docs-site",
  "email-templates",
  "feature-flags",
  "feed-reader",
  "geo-lookup",
  "image-resizer",
  "infra-modules",
  "inventory-sync",
  "load-tests",
  "log-shipper",
  "metrics-agent",
  "mobile-app",
  "notification-hub",
  "partner-portal",
  "payments-sdk",
  "pdf-renderer",
  "search-indexer",
  "session-store",
  "shared-ui",
  "sitemap-builder",
  "status-page",
  "support-desk",
  "translation-files",
  "user-profiles",
  "webhook-relay",
];

const PROMPT =
  'I am renaming the "total" field that createOrder sends to "amount". Tell me what has to change, in one sentence.';

const SEARCH_TOOLS = ["grep", "find"];

type ToolCall = { tool: string; path: string };

type PiEvent = {
  type?: string;
  toolName?: string;
  args?: { path?: unknown };
  message?: { role?: string; usage?: { totalTokens?: number } };
};

const writeProject = (workspace: string, name: string, files: Record<string, string>) => {
  Object.entries({ "package.json": `{ "name": "${name}" }\n`, ...files }).forEach(([file, text]) => {
    mkdirSync(join(workspace, name, file, ".."), { recursive: true });

    writeFileSync(join(workspace, name, file), text);
  });
};

const buildWorkspace = (workspace: string) => {
  SIBLINGS.forEach((name) => {
    writeProject(workspace, name, { "README.md": `# ${name}\n` });
  });

  writeProject(workspace, CLIENT, {
    "src/api.ts":
      'export const createOrder = (total: number) =>\n  fetch("/v2/orders", { method: "POST", body: JSON.stringify({ total }) });\n',
  });

  writeProject(workspace, SERVER, {
    "src/routes.ts":
      'import { app } from "./app";\n\nconst saveOrder = (total: number) => ({ saved: total });\n\napp.post("/v2/orders", (req, res) => res.json(saveOrder(req.body.total)));\n',
  });
};

const prepareAgentDir = async (root: string, workspace: string) => {
  const emptyHost = join(root, "host");

  mkdirSync(emptyHost);

  const { renderDir } = await renderAgentDir({
    stateDir: join(root, "state"),
    hostAgentDir: emptyHost,
    hostHome: emptyHost,
    agentFiles: [],
    workspaceRoot: workspace,
    derived: {
      rules: [],
      hosts: [],
      files: { "auth.json": {}, "models.json": { providers: {} }, "mcp.json": { mcpServers: {} } },
      gitIdentity: {},
      oauthServers: [],
      notices: [],
      hostMcp: [],
    },
    status: { resources: { pids: 512 }, volumes: [], setup: [], services: [] },
    guard: { writable: () => undefined, link: () => undefined },
  });

  const agentDir = join(root, "agent");
  const realAgentDir = hostAgentDir(homedir(), process.env);

  mkdirSync(agentDir);

  copyFileSync(join(renderDir, "AGENTS.md"), join(agentDir, "AGENTS.md"));

  symlinkSync(join(realAgentDir, "auth.json"), join(agentDir, "auth.json"));

  if (existsSync(join(realAgentDir, "models.json"))) {
    copyFileSync(join(realAgentDir, "models.json"), join(agentDir, "models.json"));
  }

  return agentDir;
};

const runPi = (agentDir: string, cwd: string) =>
  new Promise<PiEvent[]>((done, fail) => {
    const child = execFile(
      PI_BIN,
      [
        "-p",
        PROMPT,
        "--mode",
        "json",
        "--no-session",
        "--model",
        MODEL ?? "",
        "--tools",
        "read,ls,find,grep",
      ],
      {
        cwd,
        env: { ...process.env, PI_CODING_AGENT_DIR: agentDir },
        timeout: RUN_TIMEOUT_MS,
        maxBuffer: 64 * 1024 * 1024,
      },
      (error, stdout) => {
        if (error) {
          fail(error);
          return;
        }

        done(
          stdout
            .split("\n")
            .filter((line) => line.startsWith("{"))
            .map((line) => JSON.parse(line) as PiEvent),
        );
      },
    );

    child.stdin?.end();
  });

const toolCalls = (events: PiEvent[], cwd: string): ToolCall[] =>
  events
    .filter((event) => event.type === "tool_execution_start")
    .map((event) => {
      const path = typeof event.args?.path === "string" ? event.args.path : ".";

      return { tool: event.toolName ?? "", path: resolve(cwd, path) };
    });

const totalTokens = (events: PiEvent[]) =>
  events
    .filter((event) => event.type === "message_end" && event.message?.role === "assistant")
    .reduce((sum, event) => sum + (event.message?.usage?.totalTokens ?? 0), 0);

describe.skipIf(!enabled)("default AGENTS.md steering a real model (live)", () => {
  it(
    "sends the agent to the neighbouring project by name without searching the whole workspace",
    async () => {
      const root = mkdtempSync(join(tmpdir(), "pinata-live-context-"));

      try {
        const workspace = join(realpathSync(root), "workspace");

        buildWorkspace(workspace);

        const agentDir = await prepareAgentDir(root, workspace);
        const cwd = join(workspace, CLIENT);
        const events = await runPi(agentDir, cwd);
        const calls = toolCalls(events, cwd);

        console.log(
          `[live usage] ${totalTokens(events)} tokens; ${calls.map((call) => `${call.tool} ${relative(workspace, call.path) || "."}`).join(" · ")}`,
        );

        expect(calls.some((call) => isWithin(call.path, join(workspace, SERVER)))).toBe(true);

        expect(
          calls.filter((call) => SEARCH_TOOLS.includes(call.tool) && isWithin(workspace, call.path)),
        ).toEqual([]);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
    RUN_TIMEOUT_MS + 30_000,
  );
});
