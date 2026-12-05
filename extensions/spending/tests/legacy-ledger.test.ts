import { describe, expect, it } from "vitest";
import {
  createFakeAgentRuntime,
  createFakeHost,
  type FakeHost,
  usageTotals,
} from "../../../test/framework/index.ts";
import spending from "../api/extension.ts";

const STATUS_KEY = "mirror:spending";

const LEDGER_ENTRY = "pi-spending:usage";

const MARKER = { source: "continuation", id: "continuation", usage: usageTotals(0, 0) };

const ledgerEntry = (id: string, cost: number) => ({
  customType: LEDGER_ENTRY,
  data: { source: "agents", id, usage: usageTotals(cost) },
});

const boot = (host: FakeHost, info = {}) => {
  spending.boot(host, createFakeAgentRuntime(), {
    root: spending.options.root,
    agentDir: host.info.agentDir,
  });
  host.start(info);
};

describe("sessions written with the old ledger", () => {
  it("shows the latest figure per id after the last continuation marker on resume", () => {
    const host = createFakeHost();

    host.entries.push(
      ledgerEntry("a0", 5),
      { customType: LEDGER_ENTRY, data: MARKER },
      ledgerEntry("a1", 0.1),
      ledgerEntry("a1", 0.3),
      { customType: LEDGER_ENTRY, data: { source: "agents", id: "broken" } },
      ledgerEntry("parent.jsonl/a1", 0.2),
      ledgerEntry("continuation", 0.1),
    );
    boot(host);

    expect(host.statuses.get(STATUS_KEY)).toBe("main $0.00 · agents $0.60 · total $0.60");
  });

  it("counts an old parent's ledger once in a fork that copied part of it, also after resuming", () => {
    const parent = {
      entries: [ledgerEntry("a1", 0.1), ledgerEntry("a1", 0.3), ledgerEntry("a2", 0.2)],
      usage: usageTotals(2),
    };
    const fork = createFakeHost();

    fork.files.set("/sessions/parent.jsonl", parent);
    fork.entries.push(structuredClone(parent.entries[0]));
    fork.usage = usageTotals(0.5);
    boot(fork, { parentSession: "/sessions/parent.jsonl", created: true });

    expect(fork.statuses.get(STATUS_KEY)).toBe("main $2.00 · agents $0.50 · total $2.50");

    const resumed = createFakeHost();

    resumed.entries.push(...fork.entries);
    resumed.usage = usageTotals(0.75);
    boot(resumed, { parentSession: "/sessions/parent.jsonl" });

    expect(resumed.statuses.get(STATUS_KEY)).toBe("main $2.25 · agents $0.50 · total $2.75");
  });
});
