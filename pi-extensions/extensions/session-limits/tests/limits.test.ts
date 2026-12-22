import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RunMode, ToolSpec } from "../../../platform/pi-adapter/index.ts";
import {
  BUSY_CHANNEL,
  HANDOFF_PENDING_CHANNEL,
  HELD_RESULTS_CHANNEL,
  handoffPath as pathFor,
} from "../../../platform/shared/index.ts";
import {
  createFakeHost,
  flushTimers as flush,
  requestTexts,
  usePrivateTmpdir,
  useTempDirs,
  VALID_HANDOFF,
} from "../../../test/framework/index.ts";
import { createLimits } from "../api/plugin.ts";
import { conversationOnly } from "../core/conversation-host.ts";
import { DEFAULT_LIMITS } from "../core/settings.ts";

usePrivateTmpdir();

const temp = useTempDirs();

const tempRoot = () => temp.make("pi-session-limits-");

const LIMITS = DEFAULT_LIMITS;

const held = (text: string) => `Held results:\n\n${text}`;

const afterHandoff = (seed = "") => {
  const at = seed.indexOf(VALID_HANDOFF);

  return at < 0 ? undefined : seed.slice(at + VALID_HANDOFF.length).trim();
};

const NOTICE_KEY = "pi-session-limits";
const HANDOFF_COMMAND = "handoff";
const HANDOFF_TYPE = "pi-handoff-seed";

const RELEASE_MS = 1_000;

const saveWith = (host: ReturnType<typeof createFakeHost>, text: string) =>
  (host.tools.get("handoff") as unknown as ToolSpec<{ content: string }, unknown>).execute(
    { content: text },
    {},
  );

const setup = (releaseDelayMs = 0, limits = LIMITS, mode: RunMode = "tui") => {
  const root = tempRoot();
  const file = join(root, "sessions", "main.jsonl");

  const host = createFakeHost({
    id: basename(root),
    file,
    cwd: join(root, "project"),
    agentDir: join(root, "agent"),
    projectTrusted: false,
    mode,
  });

  createLimits({ host: conversationOnly(host), limits: () => limits, releaseDelayMs });

  host.start();

  const handoffPath = pathFor(basename(root), { main: true });

  const saveHandoffResult = (text: string) => saveWith(host, text);

  const saveHandoff = (text: string) => {
    void saveHandoffResult(text);
  };

  const turn = (tokens: number | null) => host.turnEnd({ tokens, window: 100_000 });

  const notice = () => host.editorNotices.get(NOTICE_KEY);

  const requests = () => requestTexts(host);

  const warnings = () => host.notices.filter((notice) => notice.level === "warning");

  const busy = (value: boolean, source = "pi-subagents") => host.emit(BUSY_CHANNEL, { source, busy: value });

  return { host, handoffPath, saveHandoff, saveHandoffResult, turn, notice, busy, requests, warnings };
};

describe("session limits", () => {
  it("requests the handoff at the token cap on a large window", () => {
    const { host, requests, notice } = setup(0, { ...LIMITS, softTokens: 125_000, hardTokens: 175_000 });

    host.turnEnd({ tokens: 160_000, window: 1_000_000 });
    expect(notice()).toBe("<warning>» handoff at 175k tokens · 160.0k used");
    expect(requests()).toHaveLength(0);

    host.turnEnd({ tokens: 175_000, window: 1_000_000 });
    expect(requests()).toHaveLength(1);
    expect(notice()).toBe("<warning>» handoff at 175k tokens · 175.0k used");
  });

  it("sends the handoff instruction once as a displayed message", () => {
    const { host, requests, turn, handoffPath } = setup();

    turn(76_000);
    turn(80_000);

    expect(requests()).toHaveLength(1);
    expect(requests()[0]).toContain(handoffPath);
    expect(requests()[0].startsWith("Your context window is nearly full.")).toBe(true);
    expect(host.messages[0].message.customType).toBe("pi-handoff-request");
  });

  it("switches to a new session seeded from a valid handoff on idle", async () => {
    const { host, requests, turn, saveHandoff } = setup();

    turn(76_000);
    saveHandoff(VALID_HANDOFF);
    host.settle();
    await flush();

    expect(host.dispatched).toEqual([HANDOFF_COMMAND]);
    expect(host.newSessions).toHaveLength(1);
    expect(host.newSessions[0].parentSession).toBe(host.info.file);
    expect(host.newSessions[0].keepSelection).toBe(true);
    expect(host.newSessions[0].showPrevious).toEqual({ label: "handed off · context limit" });
    expect(host.newSessions[0].continueWithSeed).toBe(true);
    expect(host.newSessions[0].seed?.customType).toBe(HANDOFF_TYPE);
    expect(host.newSessions[0].seed?.text).toContain(
      "continues the previous session, which reached its context limit",
    );
    expect(host.newSessions[0].seed?.text).not.toContain(host.info.file);
    expect(host.newSessions[0].seed?.text).toContain(VALID_HANDOFF);
    expect(host.confirmations).toEqual([]);
    expect(requests()).toHaveLength(1);
  });

  it("waits while a source reports running work and switches once it is released", async () => {
    const { host, requests, turn, saveHandoff, busy } = setup();

    busy(true);
    turn(76_000);
    saveHandoff(VALID_HANDOFF);
    host.settle();
    await flush();

    expect(host.dispatched).toEqual([]);

    busy(false);
    await flush();
    await flush();

    expect(host.dispatched).toEqual([HANDOFF_COMMAND]);
    expect(host.newSessions).toHaveLength(1);
    expect(host.confirmations).toEqual([]);
    expect(requests()).toHaveLength(1);
  });

  it("keeps waiting until every source is released", async () => {
    const { host, turn, saveHandoff, busy } = setup();

    busy(true, "a");
    busy(true, "b");
    turn(76_000);
    saveHandoff(VALID_HANDOFF);
    host.settle();
    busy(false, "a");
    await flush();
    host.settle();
    await flush();

    expect(host.dispatched).toEqual([]);

    busy(false, "b");
    await flush();
    await flush();

    expect(host.dispatched).toEqual([HANDOFF_COMMAND]);
  });

  it("leaves the switch to the next settle when a turn follows the release", async () => {
    const { host, requests, turn, saveHandoff, busy } = setup();

    busy(true);
    turn(76_000);
    saveHandoff(VALID_HANDOFF);
    host.settle();
    busy(false);
    turn(77_000);
    await flush();

    expect(host.dispatched).toEqual([]);

    host.settle();
    await flush();

    expect(requests()).toHaveLength(1);
    expect(host.dispatched).toEqual([HANDOFF_COMMAND]);
    expect(host.newSessions).toHaveLength(1);
  });

  it("returns an invalid save to the model at once, resends once at the settle, then warns and stops", async () => {
    const { host, warnings, requests, turn, saveHandoffResult, handoffPath, notice } = setup();

    turn(76_000);

    const result = await saveHandoffResult("## Status\npartial\n");

    expect(result).toMatchObject({ isError: true });
    expect(requests()).toHaveLength(1);

    host.settle();

    expect(requests()).toHaveLength(2);
    expect(requests()[1]).toContain(handoffPath);
    expect(requests()[1]).toContain("- missing sections");

    host.settle();
    host.settle();
    turn(90_000);
    await flush();

    expect(requests()).toHaveLength(2);
    expect(warnings()).toHaveLength(1);
    expect(host.dispatched).toEqual([]);
    expect(notice()).toBe(`<error>✗ handoff failed · run /${HANDOFF_COMMAND}`);
  });

  it("still resends an automatic request after Esc", () => {
    const { host, requests, turn } = setup();

    turn(76_000);
    host.settle({ aborted: true });

    expect(requests()).toHaveLength(2);
  });

  it("refuses a save before any request and changes nothing", async () => {
    const { host, requests, turn, saveHandoffResult, handoffPath } = setup();

    const result = await saveHandoffResult(VALID_HANDOFF);

    expect(result).toMatchObject({ isError: true });
    expect(existsSync(handoffPath)).toBe(false);

    turn(30_000);
    host.settle();

    expect(host.dispatched).toEqual([]);
    expect(requests()).toEqual([]);
  });

  it("lets a second save in the same request replace the first, the last one deciding", async () => {
    const { host, turn, saveHandoff } = setup();

    turn(76_000);
    saveHandoff("## Status\npartial\n");
    saveHandoff(VALID_HANDOFF);
    host.settle();
    await flush();

    expect(host.newSessions).toHaveLength(1);
    expect(host.newSessions[0].seed?.text).toContain(VALID_HANDOFF);

    const again = setup();

    again.turn(76_000);
    again.saveHandoff(VALID_HANDOFF);
    again.saveHandoff("## Status\npartial\n");
    again.host.settle();
    await flush();

    expect(again.host.newSessions).toEqual([]);
    expect(again.requests()).toHaveLength(2);
  });

  it("has a handoff tool that refuses in print mode, where no request is ever made", async () => {
    const { host, saveHandoffResult } = setup(0, LIMITS, "print");

    expect(host.tools.has("handoff")).toBe(true);
    expect(await saveHandoffResult(VALID_HANDOFF)).toMatchObject({ isError: true });
  });

  it("warns with the error and the saved handoff's path when the new session fails", async () => {
    const { host, warnings, turn, saveHandoff, handoffPath } = setup();

    host.newSessionResult = new Error("disk full");
    turn(76_000);
    saveHandoff(VALID_HANDOFF);
    host.settle();
    await flush();

    expect(warnings()).toHaveLength(1);
    expect(warnings()[0].message).toContain("disk full");
    expect(warnings()[0].message).toContain(handoffPath);
  });

  it("leaves the switching phase when the dispatched command never runs", async () => {
    const { host, turn, saveHandoff, notice } = setup();

    host.commands.set(HANDOFF_COMMAND, { description: "", run: () => undefined });
    turn(76_000);
    saveHandoff(VALID_HANDOFF);
    host.settle();
    await flush();

    expect(notice()).toBe("<warning>» handoff at 60k tokens · 76.0k used");

    host.settle();

    expect(notice()).toBe(`<error>✗ handoff failed · run /${HANDOFF_COMMAND}`);
  });

  it("ignores a second command while the first one waits for the confirmation", async () => {
    const { host, turn, saveHandoff, busy } = setup();

    busy(true);
    turn(76_000);
    saveHandoff(VALID_HANDOFF);
    host.settle();
    await Promise.all([host.runCommand(HANDOFF_COMMAND), host.runCommand(HANDOFF_COMMAND)]);

    expect(host.confirmations).toHaveLength(1);
    expect(host.newSessions).toHaveLength(1);
  });

  it("does nothing while the context is unknown", () => {
    const { host, requests, turn } = setup();

    turn(null);
    host.turnEnd({ tokens: 90_000, window: 0 });
    host.settle();

    expect(requests()).toEqual([]);
    expect(host.dispatched).toEqual([]);
  });

  it("keeps a busy signal that a source announced in its own session start", () => {
    const root = tempRoot();

    const host = createFakeHost({
      id: basename(root),
      file: join(root, "sessions", "main.jsonl"),
      cwd: join(root, "project"),
      agentDir: join(root, "agent"),
      projectTrusted: false,
    });

    host.onSessionStart(() => host.emit(BUSY_CHANNEL, { source: "pi-subagents", busy: true }));

    createLimits({ host, limits: () => LIMITS, releaseDelayMs: 0 });

    host.start();
    host.turnEnd({ tokens: 76_000, window: 100_000 });

    void saveWith(host, VALID_HANDOFF);
    host.settle();

    expect(host.dispatched).toEqual([]);
  });

  it("switches now behind the busy confirm when the command runs while the switch waits", async () => {
    const { host, requests, turn, saveHandoff, busy } = setup();

    busy(true);
    turn(76_000);
    saveHandoff(VALID_HANDOFF);
    host.settle();
    host.confirmAnswer = false;
    await host.runCommand(HANDOFF_COMMAND);

    expect(host.confirmations).toEqual([
      {
        title: "Switch to a new session?",
        message:
          "Work reported by pi-subagents is still running and will be ended by the switch. Switch anyway?",
      },
    ]);
    expect(host.newSessions).toEqual([]);

    host.confirmAnswer = true;
    await host.runCommand(HANDOFF_COMMAND);

    expect(host.newSessions).toHaveLength(1);
    expect(host.newSessions[0].seed?.text).toContain("which reached its context limit");
    expect(requests()).toHaveLength(1);
  });
});

describe("/handoff on demand", () => {
  const FOCUS = "fix the flaky login test";

  it("asks the model for a handoff with the focus", async () => {
    const { host, requests, handoffPath, turn } = setup();

    turn(34_000);
    host.settle();
    await host.runCommand(HANDOFF_COMMAND, FOCUS);

    expect(requests()).toHaveLength(1);
    expect(host.messages[0].message.customType).toBe("pi-handoff-request");
    expect(requests()[0]).toContain(handoffPath);
    expect(requests()[0].startsWith("The user ran /handoff to continue in a fresh session.")).toBe(true);
    expect(requests()[0]).toContain(
      `The user says the next session is for: ${FOCUS}. Shape Outcome and Next around that`,
    );
  });

  it("cancels on Esc during the writing turn and sends nothing more", async () => {
    const { host, requests, saveHandoff } = setup();

    await host.runCommand(HANDOFF_COMMAND, FOCUS);
    host.settle({ aborted: true });

    expect(requests()).toHaveLength(1);

    saveHandoff(VALID_HANDOFF);
    host.settle();
    await flush();

    expect(host.dispatched).toEqual([]);
    expect(requests()).toHaveLength(1);

    await host.runCommand(HANDOFF_COMMAND);

    expect(requests()).toHaveLength(2);
    expect(requests()[1]).not.toContain(FOCUS);
  });

  it("switches after a valid file and seeds the new session with the focus", async () => {
    const { host, saveHandoff } = setup();

    await host.runCommand(HANDOFF_COMMAND, FOCUS);
    saveHandoff(VALID_HANDOFF);
    host.settle();
    await flush();

    expect(host.dispatched).toEqual([HANDOFF_COMMAND]);
    expect(host.newSessions).toHaveLength(1);
    expect(host.newSessions[0].keepSelection).toBe(true);
    expect(host.newSessions[0].showPrevious).toEqual({ label: "handed off · /handoff" });
    expect(host.newSessions[0].continueWithSeed).toBe(false);
    expect(host.newSessions[0].seed?.text).toContain("which the user handed off with /handoff");
    expect(host.newSessions[0].seed?.text).toContain(`The user said this session is for: ${FOCUS}.`);
    expect(host.newSessions[0].seed?.text).toContain(VALID_HANDOFF);
  });

  it("confirms a manual switch while work runs, and waits for it on No", async () => {
    const { host, saveHandoff, busy } = setup();

    busy(true);
    host.confirmAnswer = false;
    await host.runCommand(HANDOFF_COMMAND, FOCUS);
    saveHandoff(VALID_HANDOFF);
    host.settle();
    await flush();

    expect(host.dispatched).toEqual([HANDOFF_COMMAND]);
    expect(host.confirmations).toHaveLength(1);
    expect(host.newSessions).toEqual([]);

    busy(false);
    await flush();
    await flush();

    expect(host.confirmations).toHaveLength(1);
    expect(host.newSessions).toHaveLength(1);
    expect(host.newSessions[0].seed?.text).toContain(`The user said this session is for: ${FOCUS}.`);
  });

  it("keeps a declined manual handoff manual when the user speaks before the switch", async () => {
    const { host, saveHandoff, busy } = setup();

    busy(true);
    host.confirmAnswer = false;
    await host.runCommand(HANDOFF_COMMAND, "");
    saveHandoff(VALID_HANDOFF);
    host.settle();
    await flush();

    expect(host.input("then ship it")).toBe(true);

    busy(false);
    await flush();
    await flush();

    expect(host.messages).toHaveLength(1);
    expect(host.newSessions).toHaveLength(1);
    expect(host.newSessions[0].continueWithSeed).toBe(false);
    expect(host.newSessions[0].editorText).toBe("then ship it");
  });

  it("switches at once after a cancelled switch when the file is still valid", async () => {
    const { host, requests, saveHandoff, notice } = setup();

    host.newSessionResult = false;
    await host.runCommand(HANDOFF_COMMAND);
    saveHandoff(VALID_HANDOFF);
    host.settle();
    await flush();

    expect(notice()).toContain("handoff failed");

    host.newSessionResult = true;
    await host.runCommand(HANDOFF_COMMAND);

    expect(host.newSessions).toHaveLength(2);
    expect(requests()).toHaveLength(1);
  });

  it("asks for a fresh handoff when stuck without a valid file", async () => {
    const { host, requests } = setup();

    await host.runCommand(HANDOFF_COMMAND);
    host.settle();
    host.settle();
    await host.runCommand(HANDOFF_COMMAND);

    expect(requests()).toHaveLength(3);
    expect(host.newSessions).toEqual([]);
  });

  it("does not accept a valid file written to the path by hand while stuck", async () => {
    const { host, requests, handoffPath } = setup();

    await host.runCommand(HANDOFF_COMMAND);
    host.settle();
    host.settle();
    mkdirSync(dirname(handoffPath), { recursive: true });
    writeFileSync(handoffPath, VALID_HANDOFF);
    await host.runCommand(HANDOFF_COMMAND);

    expect(host.newSessions).toEqual([]);
    expect(requests()).toHaveLength(3);
  });
});

describe("/handoff during a turn", () => {
  const FOCUS = "fix the flaky login test";
  const QUEUED = "The session handoff starts when the current turn ends; stopping the turn (esc) cancels it.";

  afterEach(() => {
    vi.useRealTimers();
  });

  it("queues the handoff while a turn runs and sends it with the focus when the turn ends", async () => {
    const { host, requests, turn } = setup();

    host.agentStart();
    turn(34_000);
    await host.runCommand(HANDOFF_COMMAND, FOCUS);

    expect(requests()).toEqual([]);
    expect(host.notices).toEqual([{ message: QUEUED, level: "info" }]);

    turn(36_000);

    expect(requests()).toEqual([]);

    host.settle();

    expect(requests()).toHaveLength(1);
    expect(host.messages[0].delivery).toBe("run");
    expect(requests()[0].startsWith("The user ran /handoff to continue in a fresh session.")).toBe(true);
    expect(requests()[0]).toContain(`The user says the next session is for: ${FOCUS}.`);
  });

  it("drops a queued handoff on an aborted settle and sends nothing afterwards", async () => {
    const { host, requests, turn, saveHandoff } = setup();

    host.agentStart();
    await host.runCommand(HANDOFF_COMMAND, FOCUS);
    host.settle({ aborted: true });

    expect(requests()).toEqual([]);

    host.agentStart();
    turn(34_000);
    saveHandoff(VALID_HANDOFF);
    host.settle();
    await flush();

    expect(requests()).toEqual([]);
    expect(host.dispatched).toEqual([]);
  });

  it("sends the queued manual request instead of an automatic one when the context fills during the turn", async () => {
    const { host, requests, turn, notice } = setup();

    host.agentStart();
    await host.runCommand(HANDOFF_COMMAND, FOCUS);
    turn(76_000);

    expect(requests()).toEqual([]);
    expect(notice()).toBe("<warning>» handoff at 60k tokens · 76.0k used");

    host.settle();

    expect(requests()).toHaveLength(1);
    expect(requests()[0].startsWith("The user ran /handoff to continue in a fresh session.")).toBe(true);
    expect(requests()[0]).toContain(FOCUS);
    expect(host.notices.filter((notice) => notice.message.startsWith("Context is nearly full"))).toEqual([]);
    expect(notice()).toBe("<warning>» handoff at 60k tokens · 76.0k used");
  });

  it("queues after a turn end without a run start and sends at the clean settle", async () => {
    const { host, requests, turn } = setup();

    turn(34_000);
    await host.runCommand(HANDOFF_COMMAND, FOCUS);

    expect(requests()).toEqual([]);
    expect(host.notices).toEqual([{ message: QUEUED, level: "info" }]);

    host.settle();

    expect(requests()).toHaveLength(1);
    expect(requests()[0]).toContain(FOCUS);
  });

  it("sends a handoff queued during a compaction once the session is idle", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    const { host, requests } = setup();

    host.idle = false;
    await host.runCommand(HANDOFF_COMMAND, FOCUS);
    host.compact();

    expect(requests()).toEqual([]);

    host.idle = true;
    await vi.advanceTimersByTimeAsync(1_000);

    expect(requests()).toHaveLength(1);
    expect(requests()[0]).toContain(FOCUS);
    expect(host.messages[0].delivery).toBe("run");
  });
});

describe("session limits around the dispatch window", () => {
  it("goes back to waiting when a source turns busy before the switch runs and the user declines", async () => {
    const { host, turn, saveHandoff, busy } = setup();
    let announced = false;

    host.onIdle(() => {
      if (!announced && host.dispatched.length > 0) {
        announced = true;
        busy(true);
      }
    });

    host.confirmAnswer = false;
    turn(76_000);
    saveHandoff(VALID_HANDOFF);
    host.settle();
    await flush();

    expect(host.dispatched).toEqual([HANDOFF_COMMAND]);
    expect(host.confirmations).toHaveLength(1);
    expect(host.newSessions).toEqual([]);

    busy(false);
    await flush();
    await flush();

    expect(host.dispatched).toEqual([HANDOFF_COMMAND, HANDOFF_COMMAND]);
    expect(host.confirmations).toHaveLength(1);
    expect(host.newSessions).toHaveLength(1);
  });

  it("runs a command dispatched during settle only after every settle handler", async () => {
    const { host, turn, saveHandoff } = setup();
    const order: string[] = [];

    host.onIdle(() => {
      order.push(`idle handler, sessions ${host.newSessions.length}`);
    });

    turn(76_000);
    saveHandoff(VALID_HANDOFF);
    host.settle();
    await flush();

    expect(order).toEqual(["idle handler, sessions 0"]);
    expect(host.newSessions).toHaveLength(1);
  });
});

describe("release timer", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const waitingSetup = () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    const context = setup(RELEASE_MS);

    context.busy(true);
    context.turn(76_000);
    context.saveHandoff(VALID_HANDOFF);
    context.host.settle();

    return context;
  };

  it("switches once the delay passes with the session idle", async () => {
    const { host, busy } = waitingSetup();

    busy(false);
    await vi.advanceTimersByTimeAsync(RELEASE_MS - 1);

    expect(host.dispatched).toEqual([]);

    await vi.advanceTimersByTimeAsync(1);

    expect(host.dispatched).toEqual([HANDOFF_COMMAND]);
    expect(host.newSessions).toHaveLength(1);
  });

  it("does nothing when the session is not idle when the timer fires", async () => {
    const { host, busy } = waitingSetup();

    busy(false);
    host.idle = false;
    await vi.advanceTimersByTimeAsync(RELEASE_MS);

    expect(host.dispatched).toEqual([]);
  });

  it("holds the switch when a source turns busy again before the timer fires", async () => {
    const { host, busy } = waitingSetup();

    busy(false);
    await vi.advanceTimersByTimeAsync(RELEASE_MS / 2);
    busy(true);
    await vi.advanceTimersByTimeAsync(RELEASE_MS);

    expect(host.dispatched).toEqual([]);

    busy(false);
    await vi.advanceTimersByTimeAsync(RELEASE_MS);

    expect(host.dispatched).toEqual([HANDOFF_COMMAND]);
  });

  it("is cancelled by session shutdown", async () => {
    const { host, busy } = waitingSetup();

    busy(false);
    await host.shutdown();
    await vi.advanceTimersByTimeAsync(RELEASE_MS);

    expect(host.dispatched).toEqual([]);
  });
});

describe("handoff seed message", () => {
  it("draws the seed of a new session as a row with the expand key the host names", () => {
    const { host } = setup();

    expect(
      host.renderMessage(HANDOFF_TYPE, { text: "Carry on. More.", details: { from: "session" } }),
    ).toEqual(["» handoff from the previous session", "  ↳ Carry on. (<app.tools.expand> to expand)"]);
  });
});

describe("handoff request message", () => {
  it("is delivered after the run while one is active", () => {
    const { host, turn } = setup();

    host.idle = false;
    turn(76_000);

    expect(host.messages).toHaveLength(1);
    expect(host.messages[0]).toMatchObject({
      message: { customType: "pi-handoff-request" },
      delivery: "followUp",
    });
  });

  it("carries the tokens used and the request mark of a limit request for its row", () => {
    const { host, turn } = setup();

    turn(76_000);

    expect(host.messages[0].message.details).toEqual({ reason: "limit", tokens: 76_000, request: 60_000 });
  });

  it("draws the request row with the figures and the expand key", () => {
    const { host } = setup();

    expect(
      host.renderMessage("pi-handoff-request", {
        text: "do it",
        details: { reason: "limit", tokens: 176_000, request: 175_000 },
      }),
    ).toEqual(["» handoff requested · 176k of 175k tokens (<app.tools.expand> to expand)"]);
  });
});

describe("handoff pending and held results", () => {
  const watch = () => {
    const limits = setup();

    const pendings = () =>
      limits.host.published
        .filter((entry) => entry.channel === HANDOFF_PENDING_CHANNEL)
        .map((entry) => (entry.data as { pending: boolean }).pending);

    const hold = (text: string, source = "pi-subagents") =>
      limits.host.emit(HELD_RESULTS_CHANNEL, { source, text });

    const seed = () => limits.host.newSessions[0]?.seed?.text ?? "";

    return { ...limits, pendings, hold, seed };
  };

  it("announces the pending handoff when the request is sent and keeps it through the resend", () => {
    const { host, turn, pendings, requests } = watch();

    turn(76_000);

    expect(pendings()).toEqual([false, true]);

    host.settle();

    expect(requests()).toHaveLength(2);
    expect(pendings()).toEqual([false, true]);
  });

  it("clears the pending handoff when the session gives up", () => {
    const { host, turn, pendings } = watch();

    turn(76_000);
    host.settle();
    host.settle();

    expect(pendings()).toEqual([false, true, false]);
  });

  it("clears the pending handoff and the held results when the user cancels a manual handoff", async () => {
    const { host, pendings, hold, saveHandoff, seed } = watch();

    await host.runCommand(HANDOFF_COMMAND, "");
    hold("stale result");
    host.settle({ aborted: true });

    expect(pendings()).toEqual([false, true, false]);

    await host.runCommand(HANDOFF_COMMAND, "");
    saveHandoff(VALID_HANDOFF);
    host.settle();
    await flush();

    expect(host.newSessions).toHaveLength(1);
    expect(seed()).not.toContain("stale result");
    expect(afterHandoff(seed())).toBe("");
  });

  it("clears the pending handoff when the new session is cancelled", async () => {
    const { host, turn, saveHandoff, pendings } = watch();

    host.newSessionResult = false;
    turn(76_000);
    saveHandoff(VALID_HANDOFF);
    host.settle();
    await flush();

    expect(pendings()).toEqual([false, true, false]);
  });

  it("clears the pending handoff when the dispatched switch never runs", async () => {
    const { host, turn, saveHandoff, pendings } = watch();

    host.commands.set(HANDOFF_COMMAND, { description: "", run: () => undefined });
    turn(76_000);
    saveHandoff(VALID_HANDOFF);
    host.settle();
    await flush();

    expect(pendings()).toEqual([false, true]);

    host.settle();

    expect(pendings()).toEqual([false, true, false]);
  });

  it("carries held results into the new session's seed after the handoff", async () => {
    const { host, turn, saveHandoff, hold, seed } = watch();

    turn(76_000);
    hold(held("first result"));
    hold(held("first result\n\n---\n\nsecond result"));
    hold("other result", "other-source");
    saveHandoff(VALID_HANDOFF);
    host.settle();
    await flush();

    expect(host.newSessions).toHaveLength(1);
    expect(afterHandoff(seed())).toMatch(/\n\nfirst result\n\n---\n\nsecond result\n\nother result$/);
  });

  it("switches with a result that finished after the save once the batch's busy signal drops", async () => {
    const { host, turn, saveHandoff, busy, hold, seed, requests } = watch();

    busy(true);
    turn(76_000);
    saveHandoff(VALID_HANDOFF);
    host.settle();
    await flush();

    expect(host.dispatched).toEqual([]);

    busy(false);
    hold(held("late batch result"));
    await flush();
    await flush();

    expect(requests()).toHaveLength(1);
    expect(host.dispatched).toEqual([HANDOFF_COMMAND]);
    expect(host.newSessions).toHaveLength(1);
    expect(host.newSessions[0].continueWithSeed).toBe(true);
    expect(afterHandoff(seed())).toMatch(/\n\nlate batch result$/);
  });
});

describe("messages typed during a handoff", () => {
  const IMAGE = { data: "aW1hZ2U=", mimeType: "image/png" };

  const switched = (host: ReturnType<typeof setup>["host"]) => host.newSessions[0];

  const chat = (host: ReturnType<typeof setup>["host"]) =>
    host.chat.map((item) =>
      item.kind === "assistant"
        ? item.text
        : host
            .renderEntry(item.customType, item.data, { width: 100 })
            .map((line) => line.replaceAll("─", "").trim())
            .filter(Boolean)
            .join(" | "),
    );

  const KEPT = "handing off, messages below go to the new session";

  it("keeps a message typed while the request is written or the switch waits and forwards nothing", async () => {
    const { host, turn, saveHandoff, busy } = setup();

    busy(true);
    turn(76_000);

    expect(host.input("first")).toBe(true);

    saveHandoff(VALID_HANDOFF);
    host.settle();

    expect(host.input("second")).toBe(true);
    expect(host.forwarded).toEqual([]);

    busy(false);
    await flush();
    await flush();

    expect(switched(host)?.seed?.text).not.toContain("first");
    expect(switched(host)?.followUps).toEqual([{ text: "first\n\nsecond", images: [] }]);
    expect(switched(host)?.continueWithSeed).toBe(true);
  });

  it("keeps the held batch results in the seed and the kept messages out of it", async () => {
    const { host, turn, saveHandoff } = setup();

    turn(76_000);
    host.emit(HELD_RESULTS_CHANNEL, { source: "pi-subagents", text: held("late result") });
    host.input("use the faster option");
    saveHandoff(VALID_HANDOFF);
    host.settle();
    await flush();

    expect(afterHandoff(switched(host)?.seed?.text)).toMatch(/\n\nlate result$/);
    expect(switched(host)?.seed?.text).not.toContain("use the faster option");
    expect(switched(host)?.followUps).toEqual([{ text: "use the faster option", images: [] }]);
  });

  it("shows a rule and then each kept message in the chat", () => {
    const { host, turn } = setup();

    turn(76_000);
    host.input("first");
    host.input("second", { images: [IMAGE, IMAGE] });

    expect(chat(host)).toEqual([KEPT, "first", "second | 2 images"]);
  });

  it("lets messages through while no handoff is pending", () => {
    const { host, turn } = setup();

    turn(50_000);

    expect(host.input("hello")).toBe(false);
    expect(host.forwarded.map((input) => input.text)).toEqual(["hello"]);
  });

  it("lets messages other extensions send through during a handoff", () => {
    const { host, turn } = setup();

    turn(76_000);

    expect(host.input("from a plugin", { source: "extension" })).toBe(false);
    expect(host.forwarded.map((input) => input.text)).toEqual(["from a plugin"]);
  });

  it("sends messages with images as one user message after the seed, with all their images", async () => {
    const { host, turn, saveHandoff } = setup();

    turn(76_000);
    host.input("look at this", { images: [IMAGE] });
    host.input("and this", { images: [IMAGE] });
    saveHandoff(VALID_HANDOFF);
    host.settle();
    await flush();

    expect(switched(host)?.seed?.text).not.toContain("look at this");
    expect(switched(host)?.followUps).toEqual([{ text: "look at this\n\nand this", images: [IMAGE, IMAGE] }]);
  });

  it("carries a message typed while the old session shuts down into the new one", async () => {
    const { host, turn, saveHandoff } = setup();

    turn(76_000);
    saveHandoff(VALID_HANDOFF);
    host.duringSwitch = () => {
      host.input("one more thing");
      host.input("/review it");
    };
    host.settle();
    await flush();

    expect(switched(host)?.seed?.text).not.toContain("one more thing");
    expect(switched(host)?.followUps).toEqual([
      { text: "one more thing", images: [] },
      { text: "/review it", images: [] },
    ]);
    expect(host.editorText).toBe("");
  });

  it("prefills the new session's editor after a manual handoff and drops images with a notice", async () => {
    const { host, saveHandoff } = setup();

    await host.runCommand(HANDOFF_COMMAND, "");
    host.input("/review the plan");
    host.input("then the tests", { images: [IMAGE] });
    saveHandoff(VALID_HANDOFF);
    host.settle();
    await flush();

    expect(switched(host)?.continueWithSeed).toBe(false);
    expect(switched(host)?.editorText).toBe("/review the plan\n\nthen the tests");
    expect(switched(host)?.followUps ?? []).toEqual([]);
    expect(switched(host)?.seed?.text).not.toContain("then the tests");
    expect(host.notices.at(-1)?.level).toBe("warning");
  });

  it("puts kept messages back in the editor when the handoff is given up", () => {
    const { host, turn } = setup();

    turn(76_000);
    host.input("do this next");
    host.input("and this", { images: [IMAGE, IMAGE] });
    host.editorText = "draft";
    host.settle();
    host.settle();

    expect(host.editorText).toBe("do this next\n\nand this\n\ndraft");
    expect(host.notices.at(-1)?.message).toContain("2 images attached during the handoff");
    expect(host.input("now it goes through")).toBe(false);
  });

  it("puts kept messages back in the editor when the new session is cancelled", async () => {
    const { host, turn, saveHandoff } = setup();

    host.newSessionResult = false;
    turn(76_000);
    host.input("keep going");
    saveHandoff(VALID_HANDOFF);
    host.settle();
    await flush();

    expect(host.editorText).toBe("keep going");
  });

  it("puts kept messages back in the editor when the new session fails", async () => {
    const { host, turn, saveHandoff } = setup();

    host.newSessionResult = new Error("disk full");
    turn(76_000);
    host.input("keep going");
    saveHandoff(VALID_HANDOFF);
    host.settle();
    await flush();

    expect(host.editorText).toBe("keep going");
  });

  it("gives up a stalled switch when the user types, lets the message through and restores the kept ones", async () => {
    const { host, turn, saveHandoff } = setup();

    host.commands.set(HANDOFF_COMMAND, { description: "", run: () => undefined });
    turn(76_000);
    host.input("first");
    saveHandoff(VALID_HANDOFF);
    host.settle();
    await flush();

    expect(host.input("are you there?")).toBe(false);
    expect(host.forwarded.map((input) => input.text)).toEqual(["are you there?"]);
    expect(host.editorText).toBe("first");
    expect(host.newSessions).toEqual([]);
  });

  it("puts kept messages back in the editor when a manual handoff is cancelled", async () => {
    const { host } = setup();

    await host.runCommand(HANDOFF_COMMAND, "");
    host.input("never mind");
    host.settle({ aborted: true });

    expect(host.editorText).toBe("never mind");
  });
});
