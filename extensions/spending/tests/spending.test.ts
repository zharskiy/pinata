import { describe, expect, it } from "vitest";
import { parseSessionCost, SESSION_COST_CHANNEL, USAGE_CHANNEL } from "../../../platform/shared/index.ts";
import {
  createFakeAgentRuntime,
  createFakeHost,
  type FakeHost,
  usageTotals,
} from "../../../test/framework/index.ts";
import spending from "../api/extension.ts";
import { USAGE_ENTRY } from "../core/ledger.ts";

const STATUS_KEY = "mirror:spending";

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
    host.emit(USAGE_CHANNEL, { source, id, usage: usageTotals(cost) });
  };

  const usageEntries = () => host.entries.filter((entry) => entry.customType === USAGE_ENTRY);

  const lastCost = () =>
    host.published.filter((entry) => entry.channel === SESSION_COST_CHANNEL).at(-1)?.data;

  return { host, report, usageEntries, lastCost };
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

  it("lists each source and marks subscription sessions", () => {
    const { host, report } = setup(true);

    report("jobs", "j1", 0.25);
    report("agents", "a1", 0.5);

    expect(host.statuses.get(STATUS_KEY)).toBe("main $0.00 · agents $0.50 · jobs $0.25 · total $0.75 (sub)");
  });

  it("ignores malformed payloads", () => {
    const { host } = setup();

    host.emit(USAGE_CHANNEL, { source: "agents", id: "a1", usage: { cost: 1 } });
    host.emit(USAGE_CHANNEL, null);
    host.settle();

    expect(host.statuses.get(STATUS_KEY)).toBeUndefined();
    expect(host.entries).toEqual([]);
  });

  it("refreshes main on idle", () => {
    const { host, report } = setup();

    report("agents", "a1", 0.1);
    host.usage = usageTotals(2);
    host.settle();

    expect(host.statuses.get(STATUS_KEY)).toBe("main $2.00 · agents $0.10 · total $2.10");
  });

  it("persists changed figures on idle, not on every event while busy", () => {
    const { host, report, usageEntries } = setup();

    host.agentStart();
    report("agents", "a1", 0.1);
    report("agents", "a1", 0.2);

    expect(usageEntries()).toEqual([]);

    host.settle();
    host.settle();

    expect(usageEntries().map((entry) => entry.data)).toEqual([
      { source: "agents", id: "a1", usage: usageTotals(0.2) },
    ]);
  });

  it("persists everything known at shutdown and drops reports that arrive after it", async () => {
    const { host, report, usageEntries } = setup();

    report("agents", "a1", 0.1);
    report("agents", "a2", 0.2);
    await host.shutdown();
    report("agents", "a1", 0.4);

    expect(
      usageEntries().map((entry) => (entry.data as { usage: { cost: { total: number } } }).usage.cost.total),
    ).toEqual([0.1, 0.2]);
  });

  it("shows the same totals in a resumed session", () => {
    const { host, report } = setup();

    report("agents", "a1", 0.3);
    host.settle();

    const resumed = createFakeHost({ id: "main-session" });

    resumed.entries.push(...host.entries);
    bootSpending(resumed);
    resumed.start();

    expect(resumed.statuses.get(STATUS_KEY)).toBe("main $0.00 · agents $0.30 · total $0.30");
  });

  it("keeps the totals across a compaction", () => {
    const { host, report } = setup();

    host.usage = usageTotals(1);
    report("agents", "a1", 0.3);
    host.compact();
    host.settle();

    expect(host.statuses.get(STATUS_KEY)).toBe("main $1.00 · agents $0.30 · total $1.30");
  });

  it("inherits the whole parent session's totals in a fork, also after resuming the fork", () => {
    const parent = {
      entries: [
        { customType: USAGE_ENTRY, data: { source: "agents", id: "a1", usage: usageTotals(0.1) } },
        { customType: USAGE_ENTRY, data: { source: "agents", id: "a1", usage: usageTotals(0.3) } },
        { customType: USAGE_ENTRY, data: { source: "agents", id: "a2", usage: usageTotals(0.2) } },
      ],
      usage: usageTotals(2),
    };

    const fork = createFakeHost();

    fork.files.set("/sessions/parent.jsonl", parent);
    fork.entries.push(structuredClone(parent.entries[0]));
    fork.usage = usageTotals(0.5);
    bootSpending(fork);
    fork.start(createdFrom("/sessions/parent.jsonl"));

    expect(fork.statuses.get(STATUS_KEY)).toBe("main $2.00 · agents $0.50 · total $2.50");

    const resumed = createFakeHost();

    resumed.files.set("/sessions/parent.jsonl", parent);
    resumed.entries.push(...fork.entries);
    resumed.usage = usageTotals(0.75);
    bootSpending(resumed);
    resumed.start({ parentSession: "/sessions/parent.jsonl" });

    expect(resumed.statuses.get(STATUS_KEY)).toBe("main $2.25 · agents $0.50 · total $2.75");
  });

  it("keeps the totals across a handoff switch (new session with a parent)", () => {
    const previous = {
      entries: [
        { customType: MAIN_OFFSET_ENTRY, data: 0.5 },
        { customType: USAGE_ENTRY, data: { source: "agents", id: "a1", usage: usageTotals(0.4) } },
      ],
      usage: usageTotals(1.5),
    };
    const next = createFakeHost();

    next.files.set("/sessions/previous.jsonl", previous);
    bootSpending(next);
    next.start(createdFrom("/sessions/previous.jsonl"));

    expect(next.statuses.get(STATUS_KEY)).toBe("main $2.00 · agents $0.40 · total $2.40");

    next.usage = usageTotals(0.25);
    next.emit(USAGE_CHANNEL, { source: "agents", id: "a1", usage: usageTotals(0.1) });

    expect(next.statuses.get(STATUS_KEY)).toBe("main $2.25 · agents $0.50 · total $2.75");
  });

  it("carries inherited totals into a fork of a fork", () => {
    const fork = { entries: [{ customType: MAIN_OFFSET_ENTRY, data: 1.5 }], usage: usageTotals(0.75) };
    const grandchild = createFakeHost();

    grandchild.files.set("/sessions/fork.jsonl", fork);
    grandchild.entries.push(...structuredClone(fork.entries));
    grandchild.usage = usageTotals(0.5);
    bootSpending(grandchild);
    grandchild.start(createdFrom("/sessions/fork.jsonl"));
    grandchild.emit(USAGE_CHANNEL, { source: "agents", id: "a3", usage: usageTotals(0.1) });

    expect(grandchild.statuses.get(STATUS_KEY)).toBe("main $2.25 · agents $0.10 · total $2.35");
  });

  it("counts a new agent that draws the id of a parent agent, also after resuming the fork", () => {
    const parentEntry = {
      customType: USAGE_ENTRY,
      data: { source: "agents", id: "a1", usage: usageTotals(0.5) },
    };
    const fork = createFakeHost();

    fork.files.set("/sessions/parent.jsonl", { entries: [parentEntry], usage: usageTotals(0) });
    fork.entries.push(structuredClone(parentEntry));
    bootSpending(fork);
    fork.start(createdFrom("/sessions/parent.jsonl"));
    fork.emit(USAGE_CHANNEL, { source: "agents", id: "a1", usage: usageTotals(0.1) });
    fork.settle();

    expect(fork.statuses.get(STATUS_KEY)).toBe("main $0.00 · agents $0.60 · total $0.60");

    const resumed = createFakeHost();

    resumed.entries.push(...fork.entries);
    bootSpending(resumed);
    resumed.start();

    expect(resumed.statuses.get(STATUS_KEY)).toBe("main $0.00 · agents $0.60 · total $0.60");
  });

  it("publishes the session cost with chargeable tokens on every refresh", () => {
    const { host, report, lastCost } = setup();

    expect(lastCost()).toEqual({ total: { cost: 0, tokens: 0 }, parts: [], subscription: false });

    host.usage = usageTotals(1, 1000);
    report("agents", "a1", 0.5);

    expect(lastCost()).toEqual({
      total: { cost: 1.5, tokens: 3300 },
      parts: [
        { label: "main", cost: 1, tokens: 3000 },
        { label: "agents", cost: 0.5, tokens: 300 },
      ],
      subscription: false,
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

  it("marks subscription sessions in the published totals", () => {
    const { lastCost } = setup(true);

    expect(lastCost()).toEqual({ total: { cost: 0, tokens: 0 }, parts: [], subscription: true });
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

  it("keeps the main tokens across a handoff switch", () => {
    const previous = {
      entries: [{ customType: "pi-spending:main-tokens-offset", data: 500 }],
      usage: usageTotals(1, 1000),
    };
    const next = createFakeHost();
    const lastCost = () =>
      next.published.filter((entry) => entry.channel === SESSION_COST_CHANNEL).at(-1)?.data;

    next.files.set("/sessions/previous.jsonl", previous);
    bootSpending(next);
    next.start(createdFrom("/sessions/previous.jsonl"));
    next.usage = usageTotals(0.25, 100);
    next.settle();

    expect(lastCost()).toEqual({ total: { cost: 1.25, tokens: 3800 }, parts: [], subscription: false });
  });

  it("persists a report that arrives while the main session is idle at once", () => {
    const { report, usageEntries } = setup();

    report("agents", "a1", 0.1);

    expect(usageEntries().map((entry) => entry.data)).toEqual([
      { source: "agents", id: "a1", usage: usageTotals(0.1) },
    ]);
  });

  it("refreshes the footer after a compaction", () => {
    const { host, report } = setup();

    report("agents", "a1", 0.3);
    host.usage = usageTotals(1);
    host.compact();

    expect(host.statuses.get(STATUS_KEY)).toBe("main $1.00 · agents $0.30 · total $1.30");
  });

  it("inherits once when the session starts twice with the same parent, also after resuming", () => {
    const parent = {
      entries: [{ customType: USAGE_ENTRY, data: { source: "agents", id: "a1", usage: usageTotals(0.4) } }],
      usage: usageTotals(1),
    };
    const fork = createFakeHost();

    fork.files.set("/sessions/parent.jsonl", parent);
    bootSpending(fork);
    fork.start(createdFrom("/sessions/parent.jsonl"));
    fork.start(createdFrom("/sessions/parent.jsonl"));

    expect(fork.statuses.get(STATUS_KEY)).toBe("main $1.00 · agents $0.40 · total $1.40");
    expect(fork.entries.filter((entry) => entry.customType === MAIN_OFFSET_ENTRY)).toHaveLength(1);

    const resumed = createFakeHost();

    resumed.entries.push(...fork.entries);
    bootSpending(resumed);
    resumed.start();

    expect(resumed.statuses.get(STATUS_KEY)).toBe("main $1.00 · agents $0.40 · total $1.40");
  });

  it("falls back to the session's own entries and warns when the parent cannot be read", () => {
    const host = createFakeHost();

    host.entries.push(
      { customType: MAIN_OFFSET_ENTRY, data: 0.5 },
      { customType: USAGE_ENTRY, data: { source: "agents", id: "a1", usage: usageTotals(0.2) } },
    );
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
      { customType: USAGE_ENTRY, data: { source: "agents", id: "a1", usage: usageTotals(0.2) } },
    );
    host.usage = usageTotals(1);
    bootSpending(host);
    host.start();

    expect(host.statuses.get(STATUS_KEY)).toBe("main $1.00 · agents $0.20 · total $1.20");
    expect(host.published.at(-1)?.data).toMatchObject({
      parts: [{ label: "main", cost: 1, tokens: 300 }, {}],
    });
  });

  describe("mirror into pi", () => {
    const MODEL = "acme/model-a";

    const reportFrom = (host: FakeHost, id: string, cost: number, tokens = 100, model = MODEL) => {
      host.emit(USAGE_CHANNEL, { source: "agents", id, usage: usageTotals(cost, tokens), model });
    };

    const reportWithoutModel = (host: FakeHost, id: string, cost: number) => {
      host.emit(USAGE_CHANNEL, { source: "agents", id, usage: usageTotals(cost) });
    };

    const mirrored = (id: string, cost: number, tokens = 100, model = MODEL) => ({
      model,
      usage: usageTotals(cost, tokens),
      note: `agents/${id}`,
    });

    it("mirrors a changed report once, then only the increase over the last persisted figure", () => {
      const { host } = setup();

      reportFrom(host, "a1", 1, 100);
      host.settle();

      expect(host.mirrored).toEqual([mirrored("a1", 1, 100)]);

      reportFrom(host, "a1", 3, 300);
      reportFrom(host, "a1", 3, 300);
      reportFrom(host, "a1", 2, 300);
      host.settle();

      expect(host.mirrored).toEqual([mirrored("a1", 1, 100), mirrored("a1", 2, 200)]);
    });

    it("mirrors plain field differences, so a field that falls and rises again adds up to the latest report", () => {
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

      expect(host.mirrored.map(({ usage }) => usage.input)).toEqual([10, -5, 5]);
      expect(host.mirrored.reduce((sum, { usage }) => sum + usage.input, 0)).toBe(10);
    });

    it("attributes each increase to the model reported with it", () => {
      const { host } = setup();

      reportFrom(host, "a1", 1, 100, "acme/model-a");
      reportFrom(host, "a1", 3, 100, "acme/model-b");

      expect(host.mirrored).toEqual([
        mirrored("a1", 1, 100, "acme/model-a"),
        mirrored("a1", 2, 0, "acme/model-b"),
      ]);
    });

    it("persists a report without a model but does not mirror it", () => {
      const { host, usageEntries } = setup();

      reportWithoutModel(host, "a1", 1);
      host.emit(USAGE_CHANNEL, { source: "agents", id: "a2", usage: usageTotals(1), model: "no-slash" });

      expect(usageEntries()).toHaveLength(2);
      expect(host.mirrored).toEqual([]);
    });

    it("mirrors on idle and at shutdown, not on every event while busy", async () => {
      const { host } = setup();

      host.agentStart();
      reportFrom(host, "a1", 1);
      reportFrom(host, "a1", 2);

      expect(host.mirrored).toEqual([]);

      host.settle();
      host.settle();

      expect(host.mirrored).toEqual([mirrored("a1", 2)]);

      host.agentStart();
      reportFrom(host, "a1", 4, 300);
      await host.shutdown();
      reportFrom(host, "a1", 8, 900);

      expect(host.mirrored).toEqual([mirrored("a1", 2), mirrored("a1", 2, 200)]);
    });

    it("mirrors nothing again after a resume, and later only the increase over the restored figure", () => {
      const { host } = setup();

      reportFrom(host, "a1", 1);

      const resumed = createFakeHost({ id: "main-session" });

      resumed.entries.push(...host.entries);
      bootSpending(resumed);
      resumed.start();
      resumed.settle();

      expect(resumed.mirrored).toEqual([]);
      expect(resumed.statuses.get(STATUS_KEY)).toBe("main $0.00 · agents $1.00 · total $1.00");

      reportFrom(resumed, "a1", 4, 300);

      expect(resumed.mirrored).toEqual([mirrored("a1", 3, 200)]);
    });

    it("never mirrors the reports a fork or a handoff inherits", () => {
      const parent = {
        entries: [
          {
            customType: USAGE_ENTRY,
            data: { source: "agents", id: "a1", usage: usageTotals(1), model: MODEL },
          },
        ],
        usage: usageTotals(2),
      };
      const fork = createFakeHost();

      fork.files.set("/sessions/parent.jsonl", parent);
      fork.entries.push(structuredClone(parent.entries[0]));
      bootSpending(fork);
      fork.start(createdFrom("/sessions/parent.jsonl"));
      fork.settle();

      expect(fork.mirrored).toEqual([]);
      expect(fork.statuses.get(STATUS_KEY)).toBe("main $2.00 · agents $1.00 · total $3.00");

      reportFrom(fork, "a2", 1);

      expect(fork.mirrored).toEqual([mirrored("a2", 1)]);

      const handoff = createFakeHost();

      handoff.files.set("/sessions/parent.jsonl", parent);
      bootSpending(handoff);
      handoff.start(createdFrom("/sessions/parent.jsonl"));
      handoff.settle();

      expect(handoff.mirrored).toEqual([]);
      expect(handoff.statuses.get(STATUS_KEY)).toBe("main $2.00 · agents $1.00 · total $3.00");
    });

    it("resumes a session written before the mirror without back-filling it", () => {
      const host = createFakeHost();

      host.entries.push({
        customType: USAGE_ENTRY,
        data: { source: "agents", id: "a1", usage: usageTotals(1) },
      });
      bootSpending(host);
      host.start();
      host.settle();

      expect(host.mirrored).toEqual([]);
      expect(host.statuses.get(STATUS_KEY)).toBe("main $0.00 · agents $1.00 · total $1.00");

      reportFrom(host, "a1", 2);

      expect(host.mirrored).toEqual([mirrored("a1", 1, 0)]);
    });

    it("publishes the same totals whether a report is mirrored or not", () => {
      const withModel = setup();
      const withoutModel = setup();

      withModel.host.usage = usageTotals(1);
      withoutModel.host.usage = usageTotals(1);
      reportFrom(withModel.host, "a1", 0.5);
      reportWithoutModel(withoutModel.host, "a1", 0.5);
      withModel.host.settle();
      withoutModel.host.settle();

      expect(withModel.host.mirrored).toHaveLength(1);
      expect(withModel.lastCost()).toEqual(withoutModel.lastCost());
      expect(withModel.host.statuses.get(STATUS_KEY)).toBe("main $1.00 · agents $0.50 · total $1.50");
    });
  });
});
