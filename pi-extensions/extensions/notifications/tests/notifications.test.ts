import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RunMode } from "../../../platform/pi-adapter/index.ts";
import { AWAITING_INPUT_CHANNEL, BUSY_CHANNEL } from "../../../platform/shared/index.ts";
import {
  createFakeAgentRuntime,
  createFakeHost,
  type FakeHost,
  useTempDirs,
} from "../../../test/framework/index.ts";
import notifications from "../api/extension.ts";
import { SETTINGS_FILE } from "../core/settings.ts";

const IDLE = { message: "pi is waiting for your input", channel: "auto" };

const temp = useTempDirs();

const prepare = (mode: RunMode = "tui", file?: unknown) => {
  const root = temp.make("pi-notifications-");
  const agentDir = join(root, "agent");
  const cwd = join(root, "project");

  mkdirSync(agentDir, { recursive: true });
  mkdirSync(cwd, { recursive: true });

  if (file !== undefined) {
    writeFileSync(join(agentDir, SETTINGS_FILE), JSON.stringify(file));
  }

  const host = createFakeHost({ mode, agentDir, cwd });

  notifications.boot(host, createFakeAgentRuntime(), { root: notifications.options.root, agentDir });

  return { host, settingsFile: join(agentDir, SETTINGS_FILE) };
};

const setup = (mode: RunMode = "tui", file?: unknown) => {
  const prepared = prepare(mode, file);

  prepared.host.start();

  return prepared.host;
};

const busy = (host: FakeHost, source: string, value: boolean) => {
  host.emit(BUSY_CHANNEL, { source, busy: value });
};

const waiting = (host: FakeHost, source: string, value: boolean, title?: string) => {
  host.emit(AWAITING_INPUT_CHANNEL, { source, waiting: value, title });
};

const advance = (ms: number) => {
  vi.advanceTimersByTime(ms);
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("idle notification", () => {
  it("fires once after the idle delay when the session settles with no busy source", () => {
    const host = setup();

    host.settle();
    advance(19_999);

    expect(host.terminalNotices).toEqual([]);

    advance(1);

    expect(host.terminalNotices).toEqual([IDLE]);

    advance(60_000);

    expect(host.terminalNotices).toEqual([IDLE]);
  });

  it("a keystroke after the settle cancels it", () => {
    const host = setup();

    host.settle();
    advance(5_000);
    host.pressKey();
    advance(60_000);

    expect(host.terminalNotices).toEqual([]);
  });

  it("a new run cancels it", () => {
    const host = setup();

    host.settle();
    advance(5_000);
    host.agentStart();
    advance(60_000);

    expect(host.terminalNotices).toEqual([]);
  });

  it("holds while a busy source is set and arms when the last source clears", () => {
    const host = setup();

    busy(host, "a", true);
    busy(host, "b", true);
    host.settle();
    advance(60_000);

    expect(host.terminalNotices).toEqual([]);

    busy(host, "a", false);
    advance(60_000);

    expect(host.terminalNotices).toEqual([]);

    busy(host, "b", false);
    advance(19_999);

    expect(host.terminalNotices).toEqual([]);

    advance(1);

    expect(host.terminalNotices).toEqual([IDLE]);
  });
});

describe("dialog notification", () => {
  it("notifies a waiting dialog after the dialog delay", () => {
    const host = setup();

    host.dialog("start", "confirm", "Allow bash?");
    advance(5_999);

    expect(host.terminalNotices).toEqual([]);

    advance(1);

    expect(host.terminalNotices).toEqual([{ message: "pi needs your input: Allow bash?", channel: "auto" }]);
  });
});

describe("awaiting-input notification", () => {
  const notice = { message: "pi needs your input: questionnaire", channel: "auto" };

  it("notifies a waiting source like a dialog, after the dialog delay and at most once", () => {
    const host = setup();

    waiting(host, "pi-questionnaire", true, "questionnaire");
    advance(5_000);
    host.pressKey();
    advance(5_999);

    expect(host.terminalNotices).toEqual([]);

    advance(1);
    host.pressKey();
    advance(60_000);

    expect(host.terminalNotices).toEqual([notice]);
  });
});

describe("channels, modes and settings", () => {
  it("rings only the bell with the bell channel", () => {
    const host = setup("tui", { channel: "bell" });

    host.settle();
    advance(20_000);

    expect(host.terminalNotices).toEqual([{ message: IDLE.message, channel: "bell" }]);
  });

  it("sends nothing with the off channel", () => {
    const host = setup("tui", { channel: "off" });

    host.settle();
    host.dialog("start", "confirm", "Allow?");
    advance(60_000);

    expect(host.terminalNotices).toEqual([]);
  });

  it("does nothing outside tui", () => {
    const host = setup("rpc");

    host.settle();
    host.dialog("start", "confirm", "Allow?");
    advance(60_000);

    expect(host.terminalNotices).toEqual([]);
  });

  it("uses the configured delays", () => {
    const host = setup("tui", { idleDelayMs: 0, dialogDelayMs: 1_000 });

    host.settle();
    advance(0);

    expect(host.terminalNotices).toEqual([IDLE]);

    host.dialog("start", "confirm", "Allow?");
    advance(1_000);

    expect(host.terminalNotices).toHaveLength(2);
  });

  it("warns about invalid settings and keeps the defaults", () => {
    const { host, settingsFile } = prepare("tui", { channel: "loud", idleDelayMs: -1 });

    host.start();

    expect(host.notices).toEqual([
      {
        message: `pi-notifications settings: ${settingsFile}: channel must be one of "auto", "bell", "off"`,
        level: "warning",
      },
      {
        message: `pi-notifications settings: ${settingsFile}: idleDelayMs must be a number between 0 and 600000`,
        level: "warning",
      },
    ]);

    host.settle();
    advance(19_999);

    expect(host.terminalNotices).toEqual([]);

    advance(1);

    expect(host.terminalNotices).toEqual([IDLE]);
  });
});
