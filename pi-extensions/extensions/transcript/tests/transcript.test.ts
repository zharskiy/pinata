import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BACKGROUND_WORK_CHANNEL } from "../../../platform/shared/index.ts";
import { createFakeHost, plainTheme } from "../../../test/framework/index.ts";
import { createTranscript } from "../api/plugin.ts";

const ANSWER = "pi-transcript:answer";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(1_000_000);
});

afterEach(() => {
  vi.useRealTimers();
});

const tuiHost = () => {
  const host = createFakeHost({ mode: "tui" });

  createTranscript(host);
  host.start();

  return host;
};

const answers = (host: ReturnType<typeof tuiHost>) =>
  host.entries.filter((entry) => entry.customType === ANSWER);

describe("transcript", () => {
  it("registers the tool rows at load, with the expand key the host names", () => {
    const host = createFakeHost();

    createTranscript(host, "/home/me");

    const row = host.toolRows?.({
      name: "bash",
      args: { command: "ls" },
      argsComplete: true,
      started: true,
      isPartial: false,
      isError: false,
      expanded: false,
      cwd: "/repo",
      aborted: false,
      result: { text: "a\nb\nc\nd", images: 0 },
    });

    expect(row?.call(40, plainTheme)).toEqual(["✓ bash ls"]);
    expect(row?.result?.(60, plainTheme)[0]).toBe("  ↳ ... (1 earlier line, <app.tools.expand> to expand)");
  });

  it("sets the thinking label with the toggle hint at a tui session start", () => {
    const host = createFakeHost({ mode: "tui" });

    createTranscript(host);

    expect(host.thinkingLabels).toEqual([]);

    host.start();

    expect(host.thinkingLabels).toEqual([{ label: "∴ Thinking", hint: "(<app.thinking.toggle> to expand)" }]);
  });

  describe("answer rule", () => {
    const work = (host: ReturnType<typeof tuiHost>, count: number, source = "pi-subagents") =>
      host.emit(BACKGROUND_WORK_CHANNEL, { source, count });

    const chat = (host: ReturnType<typeof tuiHost>) =>
      host.chat.map((item) =>
        item.kind === "assistant"
          ? item.text
          : (host.renderEntry(item.customType, item.data, { width: 30 })[0] ?? "").replaceAll("─", "").trim(),
      );

    it("draws the rule right above the final answer of a turn that used tools", () => {
      const host = tuiHost();

      host.agentStart();
      host.assistantEnd({ toolCalls: 2, text: "looking" });
      vi.advanceTimersByTime(42_000);
      host.assistantEnd({ text: "both tests pass now" });

      expect(chat(host)).toEqual(["looking", "worked 42s", "both tests pass now"]);

      const [entry] = answers(host);

      expect(host.renderEntry(ANSWER, entry?.data, { width: 40 })).toEqual([
        `── worked 42s ${"─".repeat(26)}`,
      ]);

      host.settle();

      expect(answers(host)).toHaveLength(1);
    });

    it("draws it above the last reply of the settled turn, not above replies made while agents still ran", () => {
      const host = tuiHost();

      host.agentStart();
      host.assistantEnd({ toolCalls: 1, text: "spawning" });
      work(host, 1);
      host.assistantEnd({ text: "Started 5 agents" });
      host.settle();
      vi.advanceTimersByTime(60_000);
      host.agentStart();
      work(host, 2);
      host.assistantEnd({ toolCalls: 1, text: "checking" });
      work(host, 1);
      host.assistantEnd({ text: "All 20 agents completed" });
      host.settle();
      vi.advanceTimersByTime(30_000);
      host.agentStart();
      work(host, 0);
      host.assistantEnd({ text: "All 15 checks succeeded" });
      host.settle();

      expect(chat(host)).toEqual([
        "spawning",
        "Started 5 agents",
        "checking",
        "All 20 agents completed",
        "worked 1m 30s",
        "All 15 checks succeeded",
      ]);
    });

    it("adds nothing outside the TUI", () => {
      const host = createFakeHost({ mode: "rpc" });

      createTranscript(host);
      host.start();
      host.agentStart();
      host.assistantEnd({ toolCalls: 1 });
      host.assistantEnd();
      host.settle();

      expect(answers(host)).toEqual([]);
    });

    it.each([null, { ms: -1 }])("draws nothing for malformed data %j", (data) => {
      const host = tuiHost();

      expect(host.renderEntry(ANSWER, data, { width: 40 })).toEqual([]);
    });
  });
});
