import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushMicrotasks } from "../../../test/framework/index.ts";
import { useTempDirs } from "../../../test/framework/temp-dirs.ts";
import type { ParentSource } from "../child/child-extension.ts";
import { createPiRuntime } from "../child/child-runtime.ts";
import type { SkillInfo, SpawnSpec } from "../index.ts";

type InlineEntry = {
  name: string;
  factory: unknown;
  hidden?: boolean;
  replaceable?: boolean;
  builtin?: boolean;
};

type LoaderSkill = { name: string };

type LoaderOptions = {
  extensionFactories: unknown[];
  settingsManager: { isProjectTrusted(): boolean };
  noSkills?: boolean;
  additionalSkillPaths?: string[];
  skillsOverride?: (base: { skills: LoaderSkill[]; diagnostics: unknown[] }) => { skills: LoaderSkill[] };
};

const captured = vi.hoisted(() => ({
  loaderOptions: [] as LoaderOptions[],
  sessionOptions: [] as { tools?: string[]; customTools?: { name: string }[] }[],
  session: undefined as unknown,
  createModelRuntime: async (): Promise<unknown> => ({}),
}));

vi.mock("@earendil-works/pi-coding-agent", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@earendil-works/pi-coding-agent")>();

  class FakeLoader {
    constructor(options: LoaderOptions) {
      captured.loaderOptions.push(options);
    }

    reload = async () => {};
  }

  const fakeSession = {
    bindExtensions: async () => {},
    subscribe: () => () => {},
    sessionFile: undefined,
  };

  return {
    ...actual,
    DefaultResourceLoader: FakeLoader,
    ModelRuntime: { create: () => captured.createModelRuntime() },
    SessionManager: { create: () => ({}) },
    createAgentSession: async (options: { tools?: string[]; customTools?: { name: string }[] }) => {
      captured.sessionOptions.push(options);

      return { session: captured.session ?? fakeSession };
    },
  };
});

const fakeModel = { provider: "fake", id: "model", contextWindow: 100_000, cost: { input: 1, output: 1 } };

const otherModel = {
  provider: "acme",
  id: "model-b",
  contextWindow: 400_000,
  cost: { input: 1, output: 1 },
};

const parentCtx = {
  model: fakeModel,
  modelRegistry: { getAll: () => [fakeModel, otherModel], hasConfiguredAuth: () => true },
  scopedModels: [],
  isProjectTrusted: () => false,
  cwd: realpathSync(tmpdir()),
  ui: { theme: {} },
};

const runtimeWith = (parent: Partial<ParentSource> = {}, exclude: string[] = []) =>
  createPiRuntime(
    {
      ctx: () => parentCtx as never,
      settings: () => ({}) as never,
      thinking: () => "off",
      inventorySkillFiles: () => [],
      sessionSkillFiles: () => [],
      activeTools: () => [],
      mcpDisabled: () => false,
      reportError: () => undefined,
      ...parent,
    },
    { namespace: "test-ext", exclude },
  );

const runtime = runtimeWith();

const spec = (overrides: Partial<SpawnSpec>): SpawnSpec => ({
  id: "a1",
  cwd: tmpdir(),
  sessionDir: join(tmpdir(), "a1"),
  model: "fake/model",
  thinking: "off",
  customTools: [],
  promptAppend: [],
  reserveTokens: 16_384,
  skills: [],
  ...overrides,
});

const factoriesOf = (index: number) => captured.loaderOptions[index].extensionFactories as InlineEntry[];

const EVERY_MCP = [
  "codemode",
  "tool_search",
  "mcp__*",
  "list_mcp_resources",
  "list_mcp_resource_templates",
  "read_mcp_resource",
];

const MCP_BUILTINS = ["codemode", "tool-search", "mcp"];

describe("child session MCP", () => {
  beforeEach(() => {
    captured.loaderOptions.length = 0;
    captured.sessionOptions.length = 0;
  });

  it("loads pi's MCP built-ins and adds every MCP tool to a named tool list", async () => {
    await runtime.spawn(spec({ tools: ["read", "grep"] }));

    const factories = factoriesOf(0);

    expect(factories.map((entry) => entry.name)).toEqual(["test-ext-child", ...MCP_BUILTINS]);
    expect(factories.slice(1).every((entry) => entry.builtin && entry.replaceable)).toBe(true);
    expect(captured.sessionOptions[0].tools).toEqual(["read", "grep", ...EVERY_MCP]);
  });

  it("loads no MCP built-in and passes an empty list for tools: []", async () => {
    await runtime.spawn(spec({ tools: [] }));

    expect(factoriesOf(0).map((entry) => entry.name)).toEqual(["test-ext-child"]);
    expect(captured.sessionOptions[0].tools).toEqual([]);
  });

  it("gives tools: all the main session's active tools without MCP or own tools, then every MCP tool", async () => {
    const withParent = runtimeWith(
      {
        activeTools: () => [
          { name: "read", path: "builtin:read" },
          { name: "grep", path: "builtin:grep" },
          { name: "web_fetch", path: "/ext/web/index.ts" },
          { name: "run_agent", path: "/own/src/index.ts" },
          { name: "codemode", path: "builtin:codemode" },
          { name: "mcp__slack__post", path: "builtin:mcp" },
          { name: "mcp__other__get", path: "/ext/other-mcp/index.ts" },
          { name: "read_mcp_resource", path: "builtin:mcp" },
        ],
      },
      ["/own/src"],
    );

    await withParent.spawn(spec({}));

    expect(factoriesOf(0).map((entry) => entry.name)).toEqual(["test-ext-child", ...MCP_BUILTINS]);
    expect(captured.sessionOptions[0].tools).toEqual(["read", "grep", "web_fetch", ...EVERY_MCP]);
  });

  it("binds the agent's own handoff tool when another extension's tool of that name is active in the main session", async () => {
    const withMain = runtimeWith({
      activeTools: () => [
        { name: "read", path: "builtin:read" },
        { name: "handoff", path: "/ext/session-limits/index.ts" },
      ],
    });

    const own = {
      name: "handoff",
      label: "handoff",
      description: "the agent's own",
      parameters: {},
      execute: async () => ({ text: "" }),
    };

    await withMain.spawn(spec({ customTools: [own] }));

    const [options] = captured.sessionOptions;

    expect(options.tools?.filter((name) => name === "handoff")).toHaveLength(1);
    expect(options.customTools?.map((tool) => tool.name)).toEqual(["handoff"]);
  });

  it("keeps codemode and tool search but no MCP built-in or MCP tool names for mcp: false", async () => {
    await runtime.spawn(spec({ tools: ["read"], mcp: false }));

    expect(factoriesOf(0).map((entry) => entry.name)).toEqual(["test-ext-child", "codemode", "tool-search"]);
    expect(captured.sessionOptions[0].tools).toEqual(["read", "codemode", "tool_search"]);
  });

  it("leaves out pi's MCP built-in but keeps codemode and tool search when the main session has MCP off", async () => {
    const withoutMcp = runtimeWith({ mcpDisabled: () => true });

    await withoutMcp.spawn(spec({ tools: ["read"] }));

    expect(factoriesOf(0).map((entry) => entry.name)).toEqual(["test-ext-child", "codemode", "tool-search"]);
    expect(captured.sessionOptions[0].tools).toEqual(["read", ...EVERY_MCP]);
  });
});

const { make } = useTempDirs();
const root = realpathSync(make("child-folders-"));
const folder = (...parts: string[]) => join(root, ...parts);

const writeSkill = (dir: string, name: string) => {
  mkdirSync(join(dir, name), { recursive: true });
  writeFileSync(join(dir, name, "SKILL.md"), `---\nname: ${name}\ndescription: The ${name} skill\n---\n`);
};

mkdirSync(folder(".git"));
mkdirSync(folder("agent"));
mkdirSync(folder("a", "sub"), { recursive: true });
writeSkill(folder("a", ".agents", "skills"), "release");
writeSkill(folder("trusted", "b", ".pi", "skills"), "docs");
writeSkill(folder("trusted", "b", ".pi", "skills"), "deploy");
writeSkill(folder("c", ".pi", "skills"), "deploy");
symlinkSync(folder("a"), folder("alink"));
writeFileSync(
  folder("agent", "trust.json"),
  JSON.stringify({ [folder("a", "sub")]: true, [folder("trusted")]: true }),
);

beforeEach(() => {
  vi.stubEnv("PI_CODING_AGENT_DIR", folder("agent"));
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("child project trust", () => {
  const mainSession = (mainTrusted: boolean, mainCwd: string) =>
    runtimeWith({
      ctx: () => ({ ...parentCtx, cwd: mainCwd, isProjectTrusted: () => mainTrusted }) as never,
    });

  beforeEach(() => {
    captured.loaderOptions.length = 0;
  });

  it.each([
    {
      title: "keeps the main session's trust for a child in its cwd",
      mainTrusted: true,
      cwd: folder("a"),
      trusted: true,
    },
    {
      title:
        "keeps the main session's trust for a child in its cwd when that cwd is reached through a symlink",
      mainTrusted: true,
      mainCwd: folder("alink"),
      cwd: folder("alink"),
      trusted: true,
    },
    {
      title: "runs a child in the main session's cwd untrusted when the main session is untrusted",
      mainTrusted: false,
      cwd: folder("a"),
      trusted: false,
    },
    {
      title:
        "trusts a child in another folder that pi's trust store trusts through a parent when the main session is trusted",
      mainTrusted: true,
      cwd: folder("trusted", "b"),
      trusted: true,
    },
    {
      title:
        "runs a child in another folder that pi's trust store trusts untrusted when the main session is untrusted",
      mainTrusted: false,
      cwd: folder("trusted", "b"),
      trusted: false,
    },
    {
      title:
        "runs a child in another folder untrusted when pi's trust store has no decision for it, even when the main session is trusted",
      mainTrusted: true,
      cwd: folder("c"),
      trusted: false,
    },
  ])("$title", async ({ mainTrusted, mainCwd = folder("a"), cwd, trusted }) => {
    await mainSession(mainTrusted, mainCwd).spawn(spec({ cwd }));

    expect(captured.loaderOptions[0].settingsManager.isProjectTrusted()).toBe(trusted);
  });
});

describe("child skills", () => {
  const inventory = (): SkillInfo[] => [
    { name: "docs", description: "Writes docs", scope: "project", path: "/skills/docs/SKILL.md" },
    { name: "git", description: "", scope: "user", path: "/skills/git/SKILL.md" },
    { name: "style", description: "Checks style", scope: "temporary", path: "/skills/style/SKILL.md" },
    {
      name: "release",
      description: "The release skill",
      scope: "project",
      path: folder("a", ".agents", "skills", "release", "SKILL.md"),
    },
  ];

  const withSkills = runtimeWith({ inventorySkillFiles: inventory });

  const inMainProject = runtimeWith({
    inventorySkillFiles: inventory,
    ctx: () => ({ ...parentCtx, cwd: folder("a"), isProjectTrusted: () => true }) as never,
  });

  const discovered = {
    skills: [
      { name: "docs" },
      { name: "git" },
      { name: "style" },
      { name: "deploy" },
      { name: "from-extension" },
    ],
    diagnostics: [],
  };

  const keptNames = (options: LoaderOptions) =>
    (options.skillsOverride?.(discovered) ?? discovered).skills.map((skill) => skill.name);

  beforeEach(() => {
    captured.loaderOptions.length = 0;
  });

  it("gives a child the named inventory skill files instead of its own discovery", async () => {
    await withSkills.spawn(spec({ skills: ["docs", "style", "missing"] }));
    await withSkills.spawn(spec({ id: "a2", skills: [] }));

    const [named, none] = captured.loaderOptions;

    expect(named).toMatchObject({
      noSkills: true,
      additionalSkillPaths: ["/skills/docs/SKILL.md", "/skills/style/SKILL.md"],
    });
    expect(keptNames(named)).toEqual(["docs", "style"]);
    expect(none).toMatchObject({ noSkills: true, additionalSkillPaths: [] });
    expect(keptNames(none)).toEqual([]);
  });

  it.each([
    {
      title:
        "gives a child with skills in another trusted folder that folder's project skills, in place of inventory skills of the same name",
      cwd: folder("trusted", "b"),
      skills: ["docs", "git"],
      paths: [
        folder("trusted", "b", ".pi", "skills", "deploy", "SKILL.md"),
        folder("trusted", "b", ".pi", "skills", "docs", "SKILL.md"),
        "/skills/git/SKILL.md",
      ],
      kept: ["docs", "git", "deploy"],
    },
    {
      title: "gives a child in an untrusted folder no project skills from it",
      cwd: folder("c"),
      skills: ["git"],
      paths: ["/skills/git/SKILL.md"],
      kept: ["git"],
    },
    {
      title: "gives a child with no skills none of its folder's skills",
      cwd: folder("trusted", "b"),
      skills: [],
      paths: [],
      kept: [],
    },
    {
      title:
        "gives a child in a subfolder of the main project, reached through a symlink, none of the main project's skills beyond its named ones",
      cwd: folder("alink", "sub"),
      skills: ["git"],
      paths: ["/skills/git/SKILL.md"],
      kept: ["git"],
    },
  ])("$title", async ({ cwd, skills, paths, kept }) => {
    await inMainProject.spawn(spec({ cwd, skills }));

    const [options] = captured.loaderOptions;

    expect(options.additionalSkillPaths).toEqual(paths);
    expect(keptNames(options)).toEqual(kept);
  });
});

type SessionListener = (event: { type: string; aborted?: boolean; message?: unknown }) => void;

const scriptedSession = () => {
  const calls: string[] = [];
  let listener: SessionListener = () => {};
  let promptError: Error | undefined;
  const queued: string[] = [];
  const bindings: unknown[] = [];
  const appended: string[] = [];
  const entries: unknown[] = [];

  const session = {
    isStreaming: false,
    sessionFile: undefined,
    sessionManager: { getEntries: () => entries },
    bindExtensions: async (options: unknown) => {
      bindings.push(options);
    },
    subscribe: (next: SessionListener) => {
      listener = next;
      return () => {};
    },
    prompt: async (text: string) => {
      calls.push(`prompt ${text}`);

      const error = promptError;

      promptError = undefined;

      if (error) {
        throw error;
      }
    },
    steer: async (text: string) => {
      calls.push(`steer ${text}`);
    },
    followUp: async (text: string) => {
      calls.push(`followUp ${text}`);
    },
    sendCustomMessage: async (
      message: { customType: string; content: string; display: boolean; details?: unknown },
      options: { deliverAs?: string; triggerTurn?: boolean },
    ) => {
      const mode = options.deliverAs ?? (options.triggerTurn ? "trigger" : "append");
      const hidden = message.display ? "" : " (hidden)";

      calls.push(`custom ${message.customType} ${mode} ${message.content}${hidden}`);

      const error = mode === "trigger" ? promptError : undefined;

      promptError = mode === "trigger" ? undefined : promptError;

      if (error) {
        throw error;
      }

      if (mode === "append") {
        appended.push(message.customType);
      }
    },
    get pendingMessageCount() {
      return queued.length;
    },
    clearQueue: () => ({ steering: queued.splice(0), followUp: [] }),
    extensionRunner: {
      emit: async (event: { type: string }) => {
        calls.push(`emit ${event.type}`);
      },
    },
    dispose: () => {
      calls.push("dispose");
    },
  };

  return {
    session,
    calls,
    bindings,
    settle: () => listener({ type: "agent_settled", aborted: false }),
    settleAborted: () => listener({ type: "agent_settled", aborted: true }),
    seen: (customType: string, content: string) =>
      listener({ type: "message_start", message: { role: "custom", customType, content } }),
    appended,
    record: (...added: unknown[]) => {
      entries.push(...added);
    },
    leaveQueued: (text: string) => {
      queued.push(text);
    },
    failNextRun: (error: Error) => {
      promptError = error;
    },
  };
};

describe("child prompting", () => {
  beforeEach(() => {
    captured.session = undefined;
  });

  const spawnScripted = async () => {
    const scripted = scriptedSession();

    captured.session = scripted.session;

    const child = await runtime.spawn(spec({ tools: [] }));
    const events: string[] = [];

    child.subscribe((event) => {
      events.push(event.type === "assistant_message" ? `error ${event.errorMessage}` : event.type);
    });

    return { ...scripted, child, events };
  };

  const wake = (text: string) => ({ customType: "pi-subagents:wake", text });

  it("queues messages on the running prompt even before pi reports streaming", async () => {
    const { child, calls } = await spawnScripted();

    child.start("task");
    await child.send({ sender: "main", text: "hi" }, "steer");
    await child.send(wake("more"), "followUp", { hidden: true });

    expect(calls).toEqual([
      "prompt task",
      expect.stringMatching(/^steer .*hi/s),
      "custom pi-subagents:wake nextTurn more (hidden)",
    ]);
  });

  it("wakes an idle child with a hidden custom message that starts a run", async () => {
    const { child, calls, settle } = await spawnScripted();

    child.start("task");
    settle();
    await child.send(wake("again"), "followUp", { hidden: true });

    expect(calls.at(-1)).toBe("custom pi-subagents:wake trigger again (hidden)");
  });

  it("re-sends a hidden wake still queued at settle as hidden", async () => {
    const { child, calls, events, settle } = await spawnScripted();

    child.start("task");
    await child.send(wake("more"), "followUp", { hidden: true });
    settle();

    expect(calls.at(-1)).toBe("custom pi-subagents:wake trigger more (hidden)");
    expect(events).toEqual([]);
  });

  it("reports a wake whose run fails after the first turn", async () => {
    const { child, events, settle, failNextRun } = await spawnScripted();

    child.start("task");
    settle();
    failNextRun(new Error("auth expired"));
    await child.send(wake("go on"), "followUp", { hidden: true });
    await flushMicrotasks(1);

    expect(events).toEqual(["settled", "error Error: auth expired", "settled"]);
  });

  const spawnReporting = async () => {
    const scripted = scriptedSession();
    const reported: string[] = [];

    captured.session = scripted.session;

    const reportError = (message: string) => {
      reported.push(message);
    };

    const child = await runtimeWith({ reportError }).spawn(spec({ tools: [] }));

    return { ...scripted, child, reported };
  };

  it("calls every subscriber and reports one that throws, and the child still counts as settled", async () => {
    const { child, calls, settle, reported } = await spawnReporting();
    const seen: string[] = [];

    child.subscribe(() => {
      throw new Error("usage entry without cost");
    });
    child.subscribe((event) => {
      seen.push(event.type);
    });

    child.start("task");
    settle();

    expect(seen).toEqual(["settled"]);
    expect(reported).toEqual(["test-ext: agent a1: settled handler failed: usage entry without cost"]);

    await child.send({ sender: "main", text: "again" }, "followUp");

    expect(calls.at(-1)).toMatch(/^prompt .*again/s);
  });

  it("reports a run that fails after it settled instead of dropping the error", async () => {
    const { child, settle, failNextRun, reported } = await spawnReporting();
    const events: string[] = [];

    child.subscribe((event) => {
      events.push(event.type);
    });

    failNextRun(new Error("auth expired"));
    child.start("task");
    settle();
    await flushMicrotasks(1);

    expect(events).toEqual(["settled"]);
    expect(reported).toEqual(["test-ext: agent a1: run failed after it settled: auth expired"]);
  });

  it("reports nothing for a run rejected because the child was disposed", async () => {
    const { child, settle, failNextRun, reported } = await spawnReporting();

    failNextRun(new Error("aborted"));
    child.start("task");
    settle();
    await child.dispose();
    await flushMicrotasks(1);

    expect(reported).toEqual([]);
  });

  it("runs messages left in pi's queue at settle instead of reporting settled", async () => {
    const { child, calls, events, settle, leaveQueued } = await spawnScripted();

    child.start("task");
    leaveQueued("late");
    settle();

    expect(calls.at(-1)).toBe("prompt late");
    expect(events).toEqual([]);

    settle();

    expect(events).toEqual(["settled"]);
  });

  const request = { customType: "pi-handoff-request", text: "hand off", details: { reason: "limit" } };

  it("re-queues a hidden message, still hidden, ahead of the text left in pi's queue at settle", async () => {
    const { child, calls, events, settle, leaveQueued, session } = await spawnScripted();

    child.start("task");
    leaveQueued("late");
    session.isStreaming = true;
    await child.send(wake("results"), "followUp", { hidden: true });
    session.isStreaming = false;
    settle();

    expect(calls.slice(-3)).toEqual([
      "custom pi-subagents:wake followUp results (hidden)",
      "custom pi-subagents:wake nextTurn results (hidden)",
      "prompt late",
    ]);
    expect(events).toEqual([]);
  });

  it("re-queues only one of two identical custom messages when pi has taken the other", async () => {
    const { child, calls, settle, seen, session } = await spawnScripted();

    child.start("task");
    session.isStreaming = true;
    await child.send(request, "steer");
    await child.send(request, "steer");
    seen("pi-handoff-request", "hand off");
    settle();

    expect(calls.filter((call) => call.endsWith("hand off") && !call.includes("steer"))).toEqual([
      "custom pi-handoff-request trigger hand off",
    ]);
  });

  it("delivers nothing on a later send after a dispose dropped a queued custom message", async () => {
    const { child, calls, settle, session } = await spawnScripted();

    child.start("task");
    session.isStreaming = true;
    await child.send(request, "steer");
    await child.dispose();
    settle();

    expect(calls.some((call) => call.includes("trigger") || call.includes("nextTurn"))).toBe(false);
  });

  it("starts from a seed alone and queues, not prompts, the messages sent while it runs", async () => {
    const { child, calls } = await spawnScripted();

    child.start({ customType: "pi-handoff-seed", text: "the handoff", details: { from: "agent" } });
    await Promise.all([child.send({ sender: "main", text: "hi" }, "steer"), child.send(request, "steer")]);
    await flushMicrotasks(2);

    expect(calls).toEqual([
      "custom pi-handoff-seed trigger the handoff",
      expect.stringMatching(/^steer .*hi/s),
      "custom pi-handoff-request nextTurn hand off",
    ]);
    expect(calls.some((call) => call.startsWith("prompt"))).toBe(false);
  });

  it("never prompts a disposed session", async () => {
    const { child, calls } = await spawnScripted();

    await child.dispose();
    await child.send(wake("too late"), "followUp", { hidden: true });
    await child.send({ sender: "main", text: "hi" }, "steer");

    expect(calls).toEqual(["emit session_shutdown", "dispose"]);
  });

  const entry = (role: string, content: unknown[]) => ({ type: "message", message: { role, content } });

  it.each([
    ["Status: done\nfinal", ["Status: done\nfinal"]],
    ["", []],
  ])(
    "reads only the wake run's texts after a run that ended on a tool result (reply %j)",
    async (reply, texts) => {
      const { child, settle, record } = await spawnScripted();

      child.start("task");
      record(
        entry("user", [{ type: "text", text: "task" }]),
        entry("assistant", [{ type: "text", text: "Status: done\nearly answer" }, { type: "toolCall" }]),
        entry("toolResult", [{ type: "text", text: "Started batch b1" }]),
      );
      settle();
      await child.send(wake("results"), "followUp", { hidden: true });
      record({ type: "custom_message" }, entry("assistant", [{ type: "text", text: reply }]));

      expect(child.runTexts()).toEqual(texts);
    },
  );

  it("binds the child's extensions without a UI context", async () => {
    const { bindings } = await spawnScripted();

    expect(bindings).toEqual([{ mode: "print" }]);
  });
});

describe("child model runtime", () => {
  const events: string[] = [];

  beforeEach(() => {
    events.length = 0;
    captured.session = undefined;

    captured.createModelRuntime = async () => {
      events.push("create");

      return {
        dispose: async () => {
          await flushMicrotasks();

          events.push("disposed");
        },
      };
    };
  });

  afterEach(() => {
    captured.createModelRuntime = async () => ({});
  });

  it("waits for the shared runtime's dispose", async () => {
    const shared = runtimeWith();

    await shared.spawn(spec({ tools: [] }));
    await shared.spawn(spec({ id: "a2", tools: [] }));
    await shared.disposeModelRuntime();

    expect(events).toEqual(["create", "disposed"]);
  });

  it("tolerates a runtime that could not be created", async () => {
    const shared = runtimeWith();

    captured.createModelRuntime = async () => {
      throw new Error("models.json is broken");
    };

    await expect(shared.spawn(spec({ tools: [] }))).rejects.toThrow("models.json is broken");
    await expect(shared.disposeModelRuntime()).resolves.toBeUndefined();
  });
});

describe("child session model", () => {
  it("names the model the child runs on, falling back to the resolved one", async () => {
    const session: { model?: typeof fakeModel } & Record<string, unknown> = {
      bindExtensions: async () => {},
      subscribe: () => () => {},
      sessionFile: undefined,
    };

    captured.session = session;

    try {
      const child = await runtime.spawn(spec({ model: "acme/model-b" }));

      expect(child.modelRef()).toBe("acme/model-b");

      session.model = fakeModel;

      expect(child.modelRef()).toBe("fake/model");
    } finally {
      captured.session = undefined;
    }
  });

  describe("with pi's enabled models set", () => {
    const olderModel = { ...otherModel, id: "lyra-4" };
    const newerModel = { ...otherModel, id: "lyra-5" };
    const scopedRuntime = runtimeWith({
      ctx: () =>
        ({
          ...parentCtx,
          modelRegistry: { getAll: () => [fakeModel, olderModel, newerModel], hasConfiguredAuth: () => true },
          scopedModels: [{ model: olderModel }],
        }) as never,
    });

    it("spawns the enabled model over a newer one outside the scope", async () => {
      const child = await scopedRuntime.spawn(spec({ model: "lyra" }));

      expect(child.modelRef()).toBe("acme/lyra-4");
    });

    it("refuses a model outside the scope", async () => {
      await expect(scopedRuntime.spawn(spec({ model: "acme/lyra-5" }))).rejects.toThrow("acme/lyra-5");
    });
  });
});
