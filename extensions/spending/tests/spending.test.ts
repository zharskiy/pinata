import { describe, expect, it } from "vitest";
import { parseSessionCost, SESSION_COST_CHANNEL, USAGE_CHANNEL } from "../../../platform/shared/index.ts";
import {
  createFakeAgentRuntime,
  createFakeHost,
  type FakeHost,
  usageTotals,
} from "../../../test/framework/index.ts";
import spending from "../api/extension.ts";

const STATUS_KEY = "mirror:spending";

const MODEL = "acme/model-a";

const spent = (cost: number, source = "agents", tokens = 100, model = MODEL) => ({
  kind: `pi-spending:${source}`,
  model,
  usage: usageTotals(cost, tokens),
});

const resumeFrom = (host: FakeHost, info = {}) => {
  const resumed = createFakeHost(info);

  resumed.entries.push(...host.entries);
  resumed.appended.push(...host.appended);

  return resumed;
};

const createdFrom = (parentSession: string) => ({ parentSession, created: true });
const MAIN_OFFSET_ENTRY = "pi-spending:main-offset";

const bootSpending = (host: FakeHost) => {
  spending.boot(host, createFakeAgentRuntime(), {
    root: spending.options.root,
    agentDir: host.info.agentDir,
  });
};

const setup = (subscription = false) => {
  const host = createFakeHost({ id: "main-session", subscription });

  bootSpending(host);
  host.start();

  const report = (source: string, id: string, cost: number) => {
    host.emit(USAGE_CHANNEL, { source, id, usage: usageTotals(cost), model: MODEL });
  };

  const lastCost = () =>
    host.published.filter((entry) => entry.channel === SESSION_COST_CHANNEL).at(-1)?.data;

  return { host, report, lastCost };
};

describe("spending", () => {
  it("stays hidden until a source reports spend", () => {
    const { host, report } = setup();

    host.usage = usageTotals(1);
    host.settle();

    expect(host.statuses.get(STATUS_KEY)).toBeUndefined();

    report("agents", "a1", 0);

    expect(host.statuses.get(STATUS_KEY)).toBeUndefined();
  });

  it("adds every reported id to pi's main session total", () => {
    const { host, report } = setup();

    host.usage = usageTotals(1);
    report("agents", "a1", 0.1);
    report("agents", "a2", 0.2);
    report("agents", "a1", 0.05);

    expect(host.statuses.get(STATUS_KEY)).toBe("main $1.00 · agents $0.30 · total $1.30");
  });

  it("ignores malformed payloads", () => {
    const { host } = setup();

    host.emit(USAGE_CHANNEL, { source: "agents", id: "a1", usage: { cost: 1 }, model: MODEL });
    host.emit(USAGE_CHANNEL, { source: "agents", id: "a1", usage: usageTotals(1) });
    host.emit(USAGE_CHANNEL, null);
    host.settle();

    expect(host.statuses.get(STATUS_KEY)).toBeUndefined();
    expect(host.entries).toEqual([]);
    expect(host.appended).toEqual([]);
  });

  it("refreshes main on idle", () => {
    const { host, report } = setup();

    report("agents", "a1", 0.1);
    host.usage = usageTotals(2);
    host.settle();

    expect(host.statuses.get(STATUS_KEY)).toBe("main $2.00 · agents $0.10 · total $2.10");
  });

  it("persists changed figures on idle, not on every event while busy, and shows them meanwhile", () => {
    const { host, report } = setup();

    host.agentStart();
    report("agents", "a1", 0.1);
    report("agents", "a1", 0.2);

    expect(host.appended).toEqual([]);
    expect(host.statuses.get(STATUS_KEY)).toBe("main $0.00 · agents $0.20 · total $0.20");

    host.settle();
    host.settle();

    expect(host.appended).toEqual([spent(0.2)]);
    expect(host.statuses.get(STATUS_KEY)).toBe("main $0.00 · agents $0.20 · total $0.20");
  });

  it("persists everything known at shutdown and drops reports that arrive after it", async () => {
    const { host, report } = setup();

    report("agents", "a1", 0.1);
    host.agentStart();
    report("agents", "a2", 0.2);
    await host.shutdown();
    report("agents", "a1", 0.4);

    expect(host.appended).toEqual([spent(0.1), spent(0.2)]);
  });

  it("shows the same totals in a resumed session", () => {
    const { host, report } = setup();

    report("agents", "a1", 0.3);
    host.settle();

    const resumed = resumeFrom(host, { id: "main-session" });

    bootSpending(resumed);
    resumed.start();

    expect(resumed.statuses.get(STATUS_KEY)).toBe("main $0.00 · agents $0.30 · total $0.30");
  });

  it("inherits the whole parent session's totals in a fork, also after resuming the fork", () => {
    const parent = { entries: [], usage: usageTotals(2), appended: [spent(0.1), spent(0.2), spent(0.2)] };

    const fork = createFakeHost();

    fork.files.set("/sessions/parent.jsonl", parent);
    fork.appended.push(spent(0.1));
    fork.usage = usageTotals(0.5);
    bootSpending(fork);
    fork.start(createdFrom("/sessions/parent.jsonl"));

    expect(fork.statuses.get(STATUS_KEY)).toBe("main $2.00 · agents $0.50 · total $2.50");

    const resumed = resumeFrom(fork);

    resumed.files.set("/sessions/parent.jsonl", parent);
    resumed.usage = usageTotals(0.75);
    bootSpending(resumed);
    resumed.start({ parentSession: "/sessions/parent.jsonl" });

    expect(resumed.statuses.get(STATUS_KEY)).toBe("main $2.25 · agents $0.50 · total $2.75");
  });

  it("keeps the totals across a handoff switch (new session with a parent)", () => {
    const previous = {
      entries: [
        { customType: MAIN_OFFSET_ENTRY, data: 0.5 },
        { customType: "pi-spending:main-tokens-offset", data: 500 },
      ],
      usage: usageTotals(1.5),
      appended: [spent(0.4)],
    };
    const next = createFakeHost();

    next.files.set("/sessions/previous.jsonl", previous);
    bootSpending(next);
    next.start(createdFrom("/sessions/previous.jsonl"));

    expect(next.statuses.get(STATUS_KEY)).toBe("main $2.00 · agents $0.40 · total $2.40");

    next.usage = usageTotals(0.25);
    next.emit(USAGE_CHANNEL, { source: "agents", id: "a1", usage: usageTotals(0.1), model: MODEL });

    expect(next.statuses.get(STATUS_KEY)).toBe("main $2.25 · agents $0.50 · total $2.75");
    expect(next.published.at(-1)?.data).toMatchObject({ parts: [{ label: "main", tokens: 1100 }, {}] });
  });

  it("carries inherited main and agent totals into a fork of a fork once, also after resuming", () => {
    const fork = {
      entries: [
        { customType: MAIN_OFFSET_ENTRY, data: 1.5 },
        { customType: "pi-spending:sources-offset", data: [{ label: "agents", cost: 0.3, tokens: 300 }] },
      ],
      usage: usageTotals(0.75),
      appended: [spent(0.1)],
    };
    const grandchild = createFakeHost();

    grandchild.files.set("/sessions/fork.jsonl", fork);
    grandchild.entries.push(...structuredClone(fork.entries));
    grandchild.appended.push(spent(0.1));
    grandchild.usage = usageTotals(0.5);
    bootSpending(grandchild);
    grandchild.start(createdFrom("/sessions/fork.jsonl"));
    grandchild.emit(USAGE_CHANNEL, { source: "agents", id: "a3", usage: usageTotals(0.1), model: MODEL });

    expect(grandchild.statuses.get(STATUS_KEY)).toBe("main $2.25 · agents $0.50 · total $2.75");

    const resumed = resumeFrom(grandchild);

    resumed.usage = usageTotals(0.5);
    bootSpending(resumed);
    resumed.start();

    expect(resumed.statuses.get(STATUS_KEY)).toBe("main $2.25 · agents $0.50 · total $2.75");
  });

  it("publishes the session cost per source with chargeable tokens and the subscription flag on every refresh", () => {
    const { host, report, lastCost } = setup(true);

    expect(lastCost()).toEqual({ total: { cost: 0, tokens: 0 }, parts: [], subscription: true });

    host.usage = usageTotals(1, 1000);
    report("jobs", "j1", 0.25);
    report("agents", "a1", 0.5);

    expect(lastCost()).toEqual({
      total: { cost: 1.75, tokens: 3600 },
      parts: [
        { label: "main", cost: 1, tokens: 3000 },
        { label: "agents", cost: 0.5, tokens: 300 },
        { label: "jobs", cost: 0.25, tokens: 300 },
      ],
      subscription: true,
    });
    expect(parseSessionCost(lastCost())).toEqual(lastCost());
  });

  it("publishes the totals on turn end", () => {
    const { host, lastCost } = setup();
    const published = () => host.published.filter((entry) => entry.channel === SESSION_COST_CHANNEL).length;

    host.usage = usageTotals(2);
    host.turnEnd({ tokens: 1, window: 2 });

    expect(published()).toBe(2);
    expect(lastCost()).toEqual({ total: { cost: 2, tokens: 300 }, parts: [], subscription: false });
  });

  it("counts cache writes and ignores pi's own token total", () => {
    const { host, lastCost } = setup();

    host.usage = {
      input: 10,
      output: 20,
      cacheRead: 30,
      cacheWrite: 40,
      totalTokens: 7,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0.5 },
    };
    host.settle();

    expect(lastCost()).toEqual({ total: { cost: 0.5, tokens: 100 }, parts: [], subscription: false });
  });

  it("refreshes the footer after a compaction", () => {
    const { host, report } = setup();

    report("agents", "a1", 0.3);
    host.usage = usageTotals(1);
    host.compact();

    expect(host.statuses.get(STATUS_KEY)).toBe("main $1.00 · agents $0.30 · total $1.30");
  });

  it("inherits once when the session starts twice with the same parent, also after resuming", () => {
    const parent = { entries: [], usage: usageTotals(1), appended: [spent(0.4)] };
    const fork = createFakeHost();

    fork.files.set("/sessions/parent.jsonl", parent);
    bootSpending(fork);
    fork.start(createdFrom("/sessions/parent.jsonl"));
    fork.start(createdFrom("/sessions/parent.jsonl"));

    expect(fork.statuses.get(STATUS_KEY)).toBe("main $1.00 · agents $0.40 · total $1.40");
    expect(fork.entries.filter((entry) => entry.customType === MAIN_OFFSET_ENTRY)).toHaveLength(1);

    const resumed = resumeFrom(fork);

    bootSpending(resumed);
    resumed.start();

    expect(resumed.statuses.get(STATUS_KEY)).toBe("main $1.00 · agents $0.40 · total $1.40");
  });

  it("falls back to the session's own entries and warns when the parent cannot be read", () => {
    const host = createFakeHost();

    host.entries.push({ customType: MAIN_OFFSET_ENTRY, data: 0.5 });
    host.appended.push(spent(0.2));
    bootSpending(host);
    host.start(createdFrom("/sessions/missing.jsonl"));

    expect(host.statuses.get(STATUS_KEY)).toBe("main $0.50 · agents $0.20 · total $0.70");
    expect(host.notices).toEqual([
      {
        message:
          "pi-spending: could not read the parent session missing.jsonl; totals cover this session only",
        level: "warning",
      },
    ]);
  });

  it("treats a corrupted offset entry as zero", () => {
    const host = createFakeHost();

    host.entries.push(
      { customType: MAIN_OFFSET_ENTRY, data: 0.5 },
      { customType: MAIN_OFFSET_ENTRY, data: "broken" },
      { customType: "pi-spending:main-tokens-offset", data: Number.NaN },
      { customType: "pi-spending:sources-offset", data: [{ label: "agents", cost: "broken", tokens: 1 }] },
    );
    host.appended.push(spent(0.2));
    host.usage = usageTotals(1);
    bootSpending(host);
    host.start();

    expect(host.statuses.get(STATUS_KEY)).toBe("main $1.00 · agents $0.20 · total $1.20");
    expect(host.published.at(-1)?.data).toMatchObject({
      parts: [{ label: "main", cost: 1, tokens: 300 }, {}],
    });
  });

  describe("pi usage entries", () => {
    it("writes a changed figure once, then only the increase on the latest report's model", () => {
      const { host } = setup();
      const report = (cost: number, tokens: number, model: string) => {
        host.emit(USAGE_CHANNEL, { source: "agents", id: "a1", usage: usageTotals(cost, tokens), model });
      };

      report(1, 100, MODEL);
      report(3, 300, "acme/model-b");
      report(3, 300, "acme/model-b");
      report(2, 300, "acme/model-b");

      expect(host.appended).toEqual([spent(1), spent(2, "agents", 200, "acme/model-b")]);
    });

    it("writes plain field differences, so a field that falls and rises again adds up to the latest report", () => {
      const { host } = setup();
      const zero = usageTotals(0, 0);
      const report = (input: number, output: number, cost: number) => {
        host.emit(USAGE_CHANNEL, {
          source: "agents",
          id: "a1",
          model: MODEL,
          usage: { ...zero, input, output, totalTokens: input + output, cost: { ...zero.cost, total: cost } },
        });
      };

      report(10, 0, 1);
      report(5, 10, 2);
      report(10, 10, 3);

      expect(host.appended.map(({ usage }) => usage.input)).toEqual([10, -5, 5]);
    });

    it("writes nothing for a resumed session's or a fork's inherited spend and counts a new agent that reuses a parent's id", () => {
      const { host, report } = setup();

      report("agents", "a1", 1);

      const resumed = resumeFrom(host, { id: "main-session" });
      const written = resumed.appended.length;

      bootSpending(resumed);
      resumed.start();
      resumed.settle();

      expect(resumed.appended).toHaveLength(written);

      const fork = createFakeHost();

      fork.files.set("/sessions/parent.jsonl", { entries: [], usage: usageTotals(0), appended: [spent(1)] });
      bootSpending(fork);
      fork.start(createdFrom("/sessions/parent.jsonl"));
      fork.settle();
      fork.emit(USAGE_CHANNEL, { source: "agents", id: "a1", usage: usageTotals(1), model: MODEL });

      expect(fork.appended).toEqual([spent(1)]);
      expect(fork.statuses.get(STATUS_KEY)).toBe("main $0.00 · agents $2.00 · total $2.00");
    });
  });
});
