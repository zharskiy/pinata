import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type {
  SessionRecord,
  ThemeLike,
  ToolSpec,
  ViewComponent,
} from "../../../../../platform/pi-adapter/index.ts";
import { handoffSeedMessage } from "../../../../../platform/ui-kit/index.ts";
import {
  char,
  type FakeHost,
  flushMicrotasks,
  key,
  plainLines,
  plainTheme,
  userLine,
} from "../../../../../test/framework/index.ts";
import {
  createOverlayApi,
  disposeOverlays,
  formatRoutedMessage,
  initPiKeybindings,
  initPiRenderTheme,
  openLastOverlay,
  parseSessionLines,
  promptRecordEntry,
  readSessionFile,
  registerPiMessageRenderer,
  typed,
} from "../../../../../test/framework/pi/index.ts";
import { agentDefinitionsPlugin } from "../../../api/plugins/agent-definitions.ts";
import { agentRegistryPlugin } from "../../../api/plugins/agent-registry.ts";
import { agentStatusPlugin } from "../../../api/plugins/agent-status.ts";
import { agentViewPlugin } from "../../../api/plugins/agent-view.ts";
import { limitsPlugin } from "../../../api/plugins/limits.ts";
import { runAgentPlugin } from "../../../api/plugins/run-agent.ts";
import type { ViewData } from "../../../core/agent-view/source.ts";
import type { AgentRecord } from "../../../core/model/agent-record.ts";
import { agentLimit, contextUse } from "../../../core/model/context-limit.ts";
import { agentsDirFor, MANIFEST_FILE, NAMESPACE } from "../../../core/model/paths.ts";
import { defaultSettings } from "../../../core/model/settings.ts";
import type { RunAgentDetails, RunAgentParams } from "../../../core/run-agent/tools.ts";
import { createAgentView, headerLines } from "../../../ui/agent-view/view.ts";
import { agentRecord, newAgentInput } from "../../support/agent-records.ts";
import { grepSession } from "../../support/recorded-grep-session.ts";
import { createHarness, spawnAgents } from "../../support/subagents-harness.ts";

const FIXTURE = join(import.meta.dirname, "fixtures", "recorded-session.jsonl");

const RECORD_ENTRY = promptRecordEntry(NAMESPACE);

const limitOf = (record: AgentRecord) =>
  agentLimit(record.contextLimit, record.context?.window ?? 0, { ...defaultSettings(), reserveTokens: 0 });

const useOf = (record: AgentRecord) => contextUse(record.context?.tokens, limitOf(record));

initPiRenderTheme();
initPiKeybindings();

const views: ViewComponent[] = [];

const track = <T extends ViewComponent>(view: T): T => {
  views.push(view);

  return view;
};

const useFakeTime = () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(0);
});

afterEach(() => {
  views.splice(0).forEach((view) => {
    view.dispose?.();
  });
  disposeOverlays();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const fixture = () => readSessionFile(FIXTURE, RECORD_ENTRY);

const setup = (
  plugins = [agentRegistryPlugin, agentDefinitionsPlugin, runAgentPlugin, agentViewPlugin],
  options: Parameters<typeof createHarness>[1] = {},
) => {
  const harness = createHarness(plugins, options);
  const registry = harness.services.require("registry");

  const openView = async (args: string, rows = 200) => {
    await harness.host.runCommand("agents", args);

    return openLastOverlay(harness.host, rows);
  };

  const open = async (id: string, rows = 200) => {
    await harness.services.require("agentView").open(id);

    return openLastOverlay(harness.host, rows);
  };

  return { ...harness, registry, openView, open };
};

type Harness = ReturnType<typeof setup>;

const closedAgent = (
  harness: Harness,
  session: SessionRecord = fixture(),
  patch: Partial<AgentRecord> = {},
) => {
  const file = join(harness.root, `recorded-${harness.registry.list().length}.jsonl`);

  writeFileSync(file, "");
  harness.runtime.sessions.set(file, session);

  const record = harness.registry.create(
    newAgentInput(join(harness.root, "agents"), { description: "t", batchId: "b-x" }),
  );

  harness.registry.close(record.id, { state: "done", sessionFile: file, ...patch });

  return record;
};

const runningAgent = async (harness = setup()) => {
  const [record] = await spawnAgents(harness, 1);

  return { harness, record };
};

type ViewOptions = {
  rows?: number;
  record?: AgentRecord;
  back?: boolean;
  stop?: () => Promise<unknown> | undefined;
  copy?: (text: string) => Promise<void>;
  width?: number;
  theme?: ThemeLike;
};

const viewOf = (session: SessionRecord | undefined, options: ViewOptions = {}) => {
  const { api, state, transcripts } = createOverlayApi({ rows: options.rows ?? 200, theme: options.theme });
  const left = { count: 0 };
  let current: ViewData = {
    record: options.record ?? agentRecord({ id: "explorer-1", state: "done", endedAt: 0 }),
    chain: [],
    session,
  };
  let changed = () => {};
  let loads = 0;

  const view = track(
    createAgentView(
      {
        load: () => {
          loads += 1;
          return current;
        },
        back: options.back ?? false,
        limit: limitOf,
        stop: options.stop ?? (() => undefined),
        watch: (_tickMs, onChange) => {
          changed = onChange;
          return () => {};
        },
        leave: () => {
          left.count += 1;
        },
        clipboard: { copyText: options.copy ?? (async () => {}) },
      },
      api,
    ),
  );

  const update = (next: Partial<ViewData>) => {
    current = { ...current, ...next };
    changed();
  };

  const lines = (width = options.width ?? 100) => plainLines(view.render(width));

  return { view, state, transcripts, update, lines, left, loads: () => loads };
};

const RULE = (width: number) => "─".repeat(width);

const requestIndex = (lines: string[]) => lines.findIndex((line) => /^ Request · /.test(line));

const firstTextAfter = (lines: string[], index: number) => lines.slice(index + 1).find((line) => line !== "");

describe("agent view", () => {
  it("opens for a closed agent by reading its session file", async () => {
    const harness = setup();
    const runAgent = harness.host.tool<RunAgentParams, unknown>("run_agent");

    await runAgent.execute({ agents: [{ agent: "scout", task: "list agents" }] }, {});
    await flushMicrotasks();

    const record = harness.registry.list()[0] as AgentRecord;
    const child = harness.runtime.child(record.id);

    harness.host.settle();
    child.finish("Three files.");
    await flushMicrotasks();

    harness.runtime.sessions.set(String(child.sessionFile), fixture());
    mkdirSync(record.dir, { recursive: true });
    writeFileSync(String(child.sessionFile), "");

    const { view } = await harness.openView(record.id);
    const lines = plainLines(view.render(100));

    expect(lines[1]).toBe(" ✓ scout  list agents");
    expect(lines[3]).toBe(` ${record.model} · id ${record.id}`);
    expect(lines[5]).toMatch(/^ Request · \d+ lines \(r to expand, c to copy\)$/);
    expect(lines).toContain(" Three files: explorer.md, implementer.md, reviewer.md.");
  });

  it("renders the transcript with pi's message and tool components", async () => {
    const harness = setup();
    const record = closedAgent(harness);
    const { view } = await harness.openView(record.id);
    const lines = plainLines(view.render(100));
    const transcript = lines.slice(requestIndex(lines) + 1, -3);
    const order = [
      " Task from main (agent id explorer-cb2e):",
      " ls /repo/agents",
      " read /repo/agents/explorer.md",
      " Three files: explorer.md, implementer.md, reviewer.md.",
    ].map((entry) => transcript.indexOf(entry));

    expect(order.every((index) => index >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(transcript.join("\n").trimEnd()).toMatchSnapshot();
  });

  it("toggles tool detail with the tools-expand key", async () => {
    const harness = setup();
    const record = closedAgent(harness);
    const { view } = await harness.openView(record.id);
    const collapsed = plainLines(view.render(100));

    view.handleKey(key("toggleTools"));

    const expanded = plainLines(view.render(100));

    expect(collapsed).not.toContain(" - One finding per line.");
    expect(expanded).toContain(" - One finding per line.");

    view.handleKey(key("toggleTools"));

    expect(plainLines(view.render(100))).toEqual(collapsed);
  });

  it("opens at the tail and scrolls with keys and the wheel", () => {
    const record = agentRecord({ id: "explorer-1", state: "running" });
    const { view, lines } = viewOf(fixture(), { rows: 20, record });
    const top = () => Number(/ (\d+)-\d+\/\d+/.exec(lines().at(-2) ?? "")?.[1]);

    expect(view.render(100)).toHaveLength(20);
    expect(lines().at(-2)).not.toContain("end to follow");
    expect(lines().join("\n")).toContain("Three files");

    view.handleKey(key("home"));

    expect(lines()[5]).toBe(" Request · 12 lines (r to expand, c to copy)");
    expect(firstTextAfter(lines(), 5)).toBe(" Task from main (agent id explorer-cb2e):");
    expect(lines().at(-2)).toMatch(/ 1-\d+\/\d+ · end to follow$/);

    view.handleWheel?.(3);

    expect(top()).toBe(4);

    view.handleKey(key("end"));

    expect(lines().at(-2)).not.toContain("end to follow");
  });

  it("stops the agent with the x key in a Cyrillic layout", async () => {
    const { harness, record } = await runningAgent();
    const { view } = await harness.openView(record.id);

    view.handleKey(typed("ч"));
    await flushMicrotasks();

    expect(harness.registry.get(record.id)?.state).toBe("grace");
  });

  it("enters grace on the first x and closes on the second", async () => {
    const { harness, record } = await runningAgent();
    const { view } = await harness.openView(record.id);

    expect(plainLines(view.render(100)).at(-2)).toContain("x to stop");

    view.handleKey(char("x"));
    await flushMicrotasks();

    expect(harness.registry.get(record.id)?.state).toBe("grace");
    expect(plainLines(view.render(100)).at(-2)).toContain("x to close now");

    view.handleKey(char("x"));
    await flushMicrotasks();

    expect(harness.registry.get(record.id)?.state).toBe("stopped");
    expect(harness.runtime.child(record.id).aborted).toBe(true);
  });

  it("shows the worktree and branch under the model line", async () => {
    const harness = setup();
    const record = closedAgent(harness);
    const worktree = {
      path: "/project/.pi/worktrees/explorer-1-abc",
      branch: "pi-agents/explorer-1-abc",
      base: "0123abc",
      cwd: "/project/.pi/worktrees/explorer-1-abc",
    };

    harness.registry.update(record.id, { worktree });

    const { view } = await harness.openView(record.id);
    const lines = plainLines(view.render(100));

    expect(lines[4]).toBe(
      " Worktree /project/.pi/worktrees/explorer-1-abc (branch pi-agents/explorer-1-abc)",
    );
    expect(lines[5]).toBe(RULE(100));

    harness.registry.update(record.id, { worktree: { ...worktree, cleanup: "branch kept" } });

    const again = await harness.openView(record.id);

    expect(plainLines(again.view.render(100))[4]).toBe(
      " Worktree removed; branch pi-agents/explorer-1-abc kept",
    );
  });
});

describe("agent view header", () => {
  const base = (patch: Partial<AgentRecord> = {}) =>
    agentRecord({
      id: "explorer-1",
      description: "Map the auth module",
      model: "provider/model",
      startedAt: 0,
      createdAt: 0,
      ...patch,
    });

  const header = (record: AgentRecord, width = 100) =>
    headerLines({ record, chain: [] }, plainTheme, width, 0, useOf(record));

  it("renders the header per state", () => {
    const table: [Partial<AgentRecord>, string, string][] = [
      [{ state: "queued" }, " ◌ explorer  Map the auth module", " Queued"],
      [{ state: "running" }, " ⠋ explorer  Map the auth module", " Starting"],
      [
        { state: "running", turns: 1, toolCalls: 4 },
        " ⠋ explorer  Map the auth module",
        " Elapsed 0s · 4 calls",
      ],
      [{ state: "grace" }, " ◌ explorer  Map the auth module", " Stopping · Elapsed 0s"],
      [
        { state: "done", endedAt: 0, toolCalls: 1, cost: 0.04 },
        " ✓ explorer  Map the auth module",
        " 0s · 1 call · $0.04",
      ],
      [
        { state: "failed", endedAt: 0, error: "tests failed twice\nstack" },
        " ✗ explorer  Map the auth module",
        " 0s",
      ],
      [{ state: "stopped", endedAt: 0 }, " ⊘ explorer  Map the auth module", " Stopped · 0s · 0 calls"],
      [
        { state: "handoff", endedAt: 0, handoffPath: "/tmp/h.md" },
        " ⊘ explorer  Map the auth module",
        " Handed off · 0s",
      ],
    ];

    table.forEach(([patch, title, receipt]) => {
      expect(header(base(patch)).slice(0, 3)).toEqual([title, receipt, " provider/model · id explorer-1"]);
    });

    expect(header(base({ state: "failed", error: "tests failed twice\nstack" })).slice(3, 5)).toEqual([
      " tests failed twice",
      " stack",
    ]);
    expect(header(base({ state: "handoff", handoffPath: "/tmp/h.md" }))[3]).toBe(" Handoff file /tmp/h.md");
    expect(header(base({ state: "handoff", handoffPath: "/tmp/h.md", error: "missing Status" }))[3]).toBe(
      " Handoff file /tmp/h.md (invalid: missing Status)",
    );
  });

  it("wraps a long error and adds the working context to the receipt", () => {
    const error =
      "npm test failed twice after the redirect change; the session cookie is not set on the callback route";
    const record = base({
      state: "failed",
      endedAt: 130_000,
      toolCalls: 31,
      tokens: 52_400,
      cost: 0.21,
      error,
      context: { tokens: 64_000, window: 100_000, percent: 64 },
    });

    expect(header(record, 80).slice(1, 5)).toEqual([
      " 2m 10s · 31 calls · 52.4k tokens · $0.21 · working context 64.0k of 100k",
      " provider/model · id explorer-1",
      " npm test failed twice after the redirect change; the session cookie is not set",
      " on the callback route",
    ]);
  });
});

describe("agent view copy", () => {
  it("hands the pretty-printed request to the host clipboard", async () => {
    const harness = setup();
    const record = closedAgent(harness, requestSession());
    const { view } = await harness.openView(record.id);

    view.handleKey(char("c"));
    await flushMicrotasks();

    expect(harness.host.copied).toEqual([JSON.stringify(PAYLOAD, null, 2)]);
  });
});

describe("agent view with live agents", () => {
  const handoffText = [
    "## Status",
    "partial",
    "",
    "## Outcome",
    "- auth handler located in src/auth.ts",
    "",
    "## Evidence",
    "- grep for handleLogin: src/auth.ts:42",
    "",
    "## Blocker",
    "none",
    "",
    "## Next",
    "- trace token refresh",
    "",
    "## Files touched",
    "none",
  ].join("\n");

  it("follows the opened link to its live successor and stops the successor", async () => {
    useFakeTime();

    const harness = createHarness(
      [agentRegistryPlugin, agentDefinitionsPlugin, runAgentPlugin, limitsPlugin, agentViewPlugin],
      { overrides: { stopGraceSeconds: 0 } },
    );
    const registry = harness.services.require("registry");
    const runAgent = harness.host.tool<RunAgentParams, unknown>("run_agent");

    await runAgent.execute({ agents: [{ agent: "scout", task: "map the auth flow" }] }, {});
    await flushMicrotasks();
    harness.host.settle();

    const first = registry.list()[0] as AgentRecord;

    await harness.host.runCommand("agents", first.id);

    const { view } = openLastOverlay(harness.host);

    harness.runtime
      .child(first.id)
      .turn({ tokens: first.contextLimit + 500, window: 1_000_000, percent: 20 });
    await flushMicrotasks();

    mkdirSync(join(first.handoffPath, ".."), { recursive: true });
    writeFileSync(first.handoffPath, handoffText);
    harness.runtime.child(first.id).finish(first.handoffPath);
    await flushMicrotasks();
    vi.advanceTimersByTime(350);

    const second = registry.get(first.id)?.successorId as string;
    const lines = plainLines(view.render(200));

    expect(lines[1]).toMatch(/^ \S scout #2 {2}/);
    expect(lines[3]?.endsWith(`id ${second}`)).toBe(true);
    expect(lines).toContain(" Chain scout → scout #2 (2 sessions) · viewing scout #2");

    view.handleKey(char("x"));
    await flushMicrotasks();

    expect(registry.get(second)?.state).toBe("stopped");
  });

  it("refreshes the header stats with the live turn context and shows the handoff notice past the soft level", async () => {
    useFakeTime();

    const { harness, record } = await runningAgent();
    const { view } = await harness.openView(record.id);
    const notice = () => plainLines(view.render(100)).at(-3);

    harness.runtime.child(record.id).turn({ tokens: 50_000, window: 400_000, percent: 12.5 });
    await flushMicrotasks();
    vi.advanceTimersByTime(350);

    expect(notice()).toBe("");

    harness.runtime.child(record.id).turn({ tokens: 130_000, window: 400_000, percent: 32.5 });
    await flushMicrotasks();
    vi.advanceTimersByTime(350);

    expect(plainLines(view.render(100))[2]).toMatch(/ · working context 130\.0k of 150k$/);
    expect(notice()).toBe(" » handoff at 150k tokens · 130.0k used");
  });
});

describe("agent view past sessions", () => {
  type Past = {
    manifests: Record<string, unknown>[];
    sessions?: Record<string, SessionRecord>;
  };

  const STORED_COUNTERS = { chainIndex: 1, turns: 0, toolCalls: 0, tokens: 0, cost: 0 };

  const writeManifest = (host: FakeHost, manifest: Record<string, unknown>) => {
    const dir = join(agentsDirFor(host.info), String(manifest.id));

    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, MANIFEST_FILE), JSON.stringify({ ...STORED_COUNTERS, ...manifest }));
  };

  const restarted = ({ manifests, sessions = {} }: Past) =>
    setup([agentRegistryPlugin, agentDefinitionsPlugin, agentStatusPlugin, agentViewPlugin], {
      beforeStart: ({ root, host, runtime }) => {
        manifests.forEach((manifest) => {
          const name = manifest.sessionFile as string | undefined;
          const file = name && join(root, name);

          if (file) {
            writeFileSync(file, "");
            runtime.sessions.set(file, sessions[name] ?? fixture());
          }

          writeManifest(host, file ? { ...manifest, sessionFile: file } : manifest);
        });
      },
    });

  const openFromManifest = async (manifest: Record<string, unknown>) => {
    const harness = restarted({
      manifests: [{ description: "old", state: "done", sessionFile: "old.jsonl", ...manifest }],
    });
    const { view } = await harness.openView(String(manifest.id));

    return plainLines(view.render(100));
  };

  it("shows persisted counters and cost for agents of an earlier session", async () => {
    const lines = await openFromManifest({
      id: "explorer-past",
      agent: "scout",
      toolCalls: 4,
      tokens: 12_300,
      cost: 0.5,
      turns: 3,
      startedAt: 0,
      endedAt: 65_000,
    });

    expect(lines[2]).toBe(" 1m 5s · 4 calls · 12.3k tokens · $0.50");
  });

  const replyLine = (text: string) =>
    line({ role: "assistant", content: [{ type: "text", text }], stopReason: "stop" });

  const firstTask =
    "Task from main (agent id explorer-old1):\nAgent folder: /agents/explorer-old1\nFind the login handler";

  const seedLine = JSON.stringify({
    type: "custom_message",
    customType: "pi-handoff-seed",
    content: [
      "You continue the work of agent explorer-old1 as link 2 of its chain. Carry on from its Next section.",
      "",
      "## Next",
      "- Pick up the token refresh trace.",
      "",
      "Task from main (agent id explorer-old2):",
      "Agent folder: /agents/explorer-old2",
      "Original task:",
      "Find the login handler",
    ].join("\n"),
    display: true,
    details: { from: "agent", id: "explorer-old1", link: 2 },
  });

  const chained = (secondFile: string, sessions: Past["sessions"]) =>
    restarted({
      manifests: [
        {
          id: "explorer-old1",
          agent: "scout",
          description: "old",
          state: "handoff",
          successorId: "explorer-old2",
          sessionFile: "old-1.jsonl",
        },
        {
          id: "explorer-old2",
          agent: "scout",
          description: "old",
          state: "done",
          chainIndex: 2,
          predecessorId: "explorer-old1",
          sessionFile: secondFile,
        },
      ],
      sessions,
    });

  it("shows every link of a chain in order with the seam rule, the successor's seed after it and the task once", async () => {
    const release = registerPiMessageRenderer(
      "pi-handoff-seed",
      handoffSeedMessage(() => "ctrl+o"),
    );

    onTestFinished(release);

    const session = (lines: string[]) => parseSessionLines(lines, RECORD_ENTRY);
    const harness = chained("old-2.jsonl", {
      "old-1.jsonl": session([userLine(firstTask), replyLine("The handler is in src/auth.ts.")]),
      "old-2.jsonl": session([seedLine, replyLine("Refresh lives in src/token.ts.")]),
    });

    const drawn = async (id: string) => plainLines((await harness.openView(id)).view.render(200)).join("\n");
    const text = await drawn("explorer-old1");
    const order = [
      "Find the login handler",
      "The handler is in src/auth.ts.",
      "── handed off · context limit ─",
      "handoff from agent explorer-old1 · link 2",
      "You continue the work of agent explorer-old1 as link 2 of its chain.",
      "Refresh lives in src/token.ts.",
    ].map((part) => text.indexOf(part));

    expect(order.every((index) => index >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(text.split("Find the login handler")).toHaveLength(2);
    expect(text).not.toContain("Original task:");
    expect(await drawn("explorer-old2")).toBe(text);
  });
});

const line = (message: Record<string, unknown>) => JSON.stringify({ type: "message", message });

const ARGS = {
  agents: [
    { agent: "scout", task: "find callers" },
    { agent: "scout", task: "find tests" },
  ],
};

const nestedSession = (args: Record<string, unknown>, result: { text: string; details?: RunAgentDetails }) =>
  parseSessionLines(
    [
      line({ role: "user", content: [{ type: "text", text: "Task from main (agent id explorer-1): Nest" }] }),
      line({
        role: "assistant",
        content: [{ type: "toolCall", id: "ra1", name: "run_agent", arguments: args }],
        stopReason: "toolUse",
      }),
      line({
        role: "toolResult",
        toolCallId: "ra1",
        toolName: "run_agent",
        content: [{ type: "text", text: result.text }],
        details: result.details,
        isError: false,
      }),
    ],
    RECORD_ENTRY,
  );

const nestedSetup = async () => {
  const harness = setup([
    agentRegistryPlugin,
    agentDefinitionsPlugin,
    runAgentPlugin,
    agentStatusPlugin,
    agentViewPlugin,
  ]);

  await harness.host
    .tool<RunAgentParams, RunAgentDetails>("run_agent")
    .execute({ agents: [{ agent: "general", task: "nest" }] }, {});
  await flushMicrotasks();

  const parent = harness.registry.list()[0] as AgentRecord;
  const runAgent = harness.runtime
    .child(parent.id)
    .spec.customTools?.find((spec) => spec.name === "run_agent") as unknown as ToolSpec<
    RunAgentParams,
    RunAgentDetails
  >;
  const running = runAgent.execute(ARGS, {});

  await flushMicrotasks();

  const file = join(harness.root, "parent.jsonl");

  const show = (session: SessionRecord, content: string) => {
    writeFileSync(file, content);
    harness.runtime.sessions.set(file, session);
  };

  harness.registry.update(parent.id, { sessionFile: file });

  const text = async () => {
    const { lines } = await harness.open(parent.id);

    return () => lines().join("\n");
  };

  return { running, show, text };
};

describe("agent view nested run_agent calls", () => {
  it("draws a nested call with its live rows and no key hint", async () => {
    const { running, show, text } = await nestedSetup();

    show(nestedSession(ARGS, await running), "written");

    const shown = (await text())();

    expect(shown).toContain(" ◌ 2 scout agents");
    expect(shown).not.toContain("to manage");
    expect(shown).not.toContain("to list");
    expect(shown).toContain("scout  find callers");
    expect(shown).toContain("scout  find tests");
    expect(shown).toContain("Starting");
  });
});

const PAYLOAD = {
  model: "provider/model",
  system: "You are explorer…",
  tools: [
    {
      name: "read",
      description: "Read a file.",
      parameters: { type: "object", properties: { path: { type: "string" } } },
    },
  ],
  messages: [{ role: "user", content: "Task from main (agent id explorer-1): Map the auth module" }],
};

const PAYLOAD_LINES = JSON.stringify(PAYLOAD, null, 2).split("\n").length;

const requestSession = (entries = 1) =>
  parseSessionLines(
    [
      line({
        role: "user",
        content: [{ type: "text", text: "Task from main (agent id explorer-1): Map the auth module" }],
      }),
      JSON.stringify({ type: "custom", customType: RECORD_ENTRY, data: { providerPayload: PAYLOAD } }),
      ...Array.from({ length: entries }, (_, index) =>
        line({ role: "assistant", content: [{ type: "text", text: `Reply ${index}.` }], stopReason: "stop" }),
      ),
    ],
    RECORD_ENTRY,
  );

describe("agent view request block", () => {
  const openRecord = agentRecord({ id: "explorer-1" });

  it("draws a message from the caller as a user row, like the task", () => {
    const session = parseSessionLines(
      [
        userLine("Task from main (agent id explorer-1): Map the auth module"),
        userLine(formatRoutedMessage({ sender: "main", text: "Also check logout." })),
      ],
      RECORD_ENTRY,
    );
    const all = viewOf(session, { record: openRecord }).lines();
    const task = all.findIndex((entry) => entry.startsWith(" Task from main"));
    const message = all.findIndex((entry) => entry.startsWith(" [message from main]"));

    expect(message).toBeGreaterThan(task);
    expect(all[message + 1]?.trimEnd()).toBe(" Also check logout.");
  });

  it("expands the request with r and scrolls to the top", () => {
    const { view, lines, update } = viewOf(requestSession(30), { record: openRecord, rows: 10 });

    lines();
    view.handleKey(char("r"));

    const all = lines();
    const rule = all.indexOf(RULE(100));

    expect(all[rule + 1]).toBe(` Request · ${PAYLOAD_LINES} lines (r to collapse, c to copy)`);
    expect(all[rule + 2]).toBe("   {");

    update({ session: requestSession(31) });

    expect(lines().slice(0, -3)).toEqual(all.slice(0, -3));
  });
});

describe("agent view clicks", () => {
  const rowOf = (lines: string[], text: string) => lines.findIndex((entry) => entry.includes(text));

  it("maps the row through the header and the scroll position", () => {
    const { view, lines } = viewOf(grepSession(), {
      rows: 30,
      record: agentRecord({ id: "explorer-1", state: "done" }),
    });

    lines();
    view.handleKey(key("home"));
    view.handleWheel?.(8);

    const before = lines();
    const row = rowOf(before, "alpha 10");

    expect(before.at(-2)).toMatch(/ 9-29\/47$/);
    expect(row).toBeGreaterThan(0);
    expect(view.handleClick?.(5, row)).toBe(true);
    expect(lines().at(-2)).toMatch(/ 9-29\/71$/);
    expect(lines()[row]).toBe(before[row]);
  });
});
