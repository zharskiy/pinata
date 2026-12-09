import { mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  createAgentSession,
  createCodemodeExtension,
  createMcpExtension,
  createToolSearchExtension,
  DefaultResourceLoader,
  type ExtensionFactory,
  getAgentDir,
  type McpServerConfig,
  ModelRuntime,
  SessionManager,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";
import { settlesWithin } from "../../../../../shared/helpers/index.ts";
import type { AnyToolSpec, CustomMessage } from "../../../../platform/pi-adapter/index.ts";
import { replaceMainPrompt } from "../../../../platform/pi-adapter/prompt/main-prompt.ts";
import { piCustom } from "../../../../platform/pi-adapter/runtime/message-text.ts";
import { toPiTool } from "../../../../platform/pi-adapter/tools/tool-bridge.ts";
import { waitUntil } from "../../waiting.ts";
import { LIVE_TIMEOUT_MS, liveModel } from "./live-model.ts";

export type PiSessionOptions = {
  root: string;
  systemPrompt?: string;
  builtinTools?: string[];
  customTools?: AnyToolSpec[];
  skillPaths?: string[];
  extensions?: { name: string; factory: ExtensionFactory }[];
  mcpServers?: Record<string, McpServerConfig>;
};

const MCP_DISCOVERY_TOOLS = ["codemode", "tool_search"];

const SHUTDOWN_TIMEOUT_MS = 2_000;

const promptOverride = (systemPrompt: string): { name: string; factory: ExtensionFactory } => ({
  name: "main-like-prompt",
  factory: (pi) => {
    pi.on("before_agent_start", (event) => {
      replaceMainPrompt(event.systemPromptOptions, systemPrompt);
    });
  },
});

const mcpExtensions = (root: string, servers: Record<string, McpServerConfig> | undefined) => {
  if (servers === undefined) {
    return [];
  }

  const entries = Object.entries(servers).map(([name, config]) => ({ name, config, source: "eval" }));

  return [
    { name: "codemode", factory: createCodemodeExtension() },
    { name: "tool-search", factory: createToolSearchExtension() },
    {
      name: "mcp",
      factory: createMcpExtension({
        loadConfig: () => ({ servers: entries, errors: [] }),
        logPath: join(root, "mcp.log"),
      }),
    },
  ];
};

const toolOptions = (options: PiSessionOptions) => {
  if (options.builtinTools === undefined && options.customTools === undefined) {
    return {};
  }

  const customTools = options.customTools ?? [];

  const discovery = options.mcpServers === undefined ? [] : MCP_DISCOVERY_TOOLS;

  return {
    tools: [...(options.builtinTools ?? []), ...customTools.map((tool) => tool.name), ...discovery],
    customTools: customTools.map((tool) => toPiTool(tool)),
  };
};

export const openPiSession = async (options: PiSessionOptions) => {
  const cwd = join(options.root, "project");
  const { model, thinking } = liveModel();
  const agentDir = getAgentDir();
  const settingsManager = SettingsManager.inMemory({}, { projectTrusted: false });

  const loader = new DefaultResourceLoader({
    cwd,
    agentDir,
    settingsManager,
    noSkills: true,
    additionalSkillPaths: options.skillPaths ?? [],
    extensionFactories: [
      ...(options.systemPrompt === undefined ? [] : [promptOverride(options.systemPrompt)]),
      ...(options.extensions ?? []),
      ...mcpExtensions(options.root, options.mcpServers),
    ],
  });

  mkdirSync(cwd, { recursive: true });
  await loader.reload();

  const { session } = await createAgentSession({
    cwd,
    agentDir,
    modelRuntime: await ModelRuntime.create(),
    model,
    thinkingLevel: (thinking ?? "off") as never,
    resourceLoader: loader,
    settingsManager,
    sessionManager: SessionManager.create(cwd, join(options.root, "sessions")),
    ...toolOptions(options),
  });
  const counter = { settled: 0 };

  session.subscribe((event) => {
    if (event.type === "agent_settled") {
      counter.settled += 1;
    }
  });

  await session.bindExtensions({ mode: "print" });

  const ask = async (text: string) => {
    const target = counter.settled + 1;

    await session.prompt(text, { expandPromptTemplates: false });
    await waitUntil(() => counter.settled >= target, LIVE_TIMEOUT_MS, "the main-like turn to settle");
  };

  const wake = async (message: CustomMessage) => {
    const target = counter.settled + 1;

    await session.sendCustomMessage(piCustom(message, false), { triggerTurn: true });
    await waitUntil(() => counter.settled >= target, LIVE_TIMEOUT_MS, "the hidden wake turn to settle");
  };

  const close = async () => {
    await settlesWithin(
      session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" }),
      SHUTDOWN_TIMEOUT_MS,
    );

    session.dispose();
  };

  return { cwd, session, ask, wake, settledRuns: () => counter.settled, close };
};
