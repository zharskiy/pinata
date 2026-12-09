import { describe, expect, it } from "vitest";
import type { UsageTotals } from "../../../platform/pi-adapter/index.ts";
import type { UsageReport } from "../../../platform/shared/index.ts";
import { usageTotals } from "../../../test/framework/index.ts";
import { createLedger } from "../core/ledger.ts";

const report = (source: string, id: string, usage: UsageTotals): UsageReport => ({
  source,
  id,
  usage,
  model: "acme/model-a",
});

const createWrites = () => {
  const writes: { id: string; cost: number }[] = [];
  const ledger = createLedger((written, increase) => {
    writes.push({ id: written.id, cost: Number(increase.cost.total.toFixed(6)) });

    return true;
  });

  return { writes, ledger };
};

const pendingCosts = (ledger: ReturnType<typeof createLedger>) =>
  ledger.pending().map(({ source, usage }) => [source, Number(usage.cost.total.toFixed(6))]);

describe("ledger", () => {
  it("keeps a figure per id only when neither cost nor tokens go down and holds it as pending until persisted", () => {
    const { ledger } = createWrites();

    expect(ledger.record(report("agents", "a1", usageTotals(0.1)))).toBe(true);
    expect(ledger.record(report("agents", "a1", usageTotals(0.05, 200)))).toBe(false);
    expect(ledger.record(report("agents", "a1", usageTotals(0.2, 50)))).toBe(false);
    expect(ledger.record(report("agents", "a1", usageTotals(0.1)))).toBe(false);
    expect(ledger.record(report("agents", "a1", usageTotals(0.1, 200)))).toBe(true);
    ledger.record(report("agents", "a2", usageTotals(0.2)));
    ledger.record(report("jobs", "a1", usageTotals(0.4)));

    expect(pendingCosts(ledger)).toEqual([
      ["agents", 0.1],
      ["agents", 0.2],
      ["jobs", 0.4],
    ]);

    ledger.persist();

    expect(pendingCosts(ledger)).toEqual([]);
  });

  it("writes only the increase of figures that changed since the last persist", () => {
    const { writes, ledger } = createWrites();

    ledger.record(report("agents", "a1", usageTotals(0.1)));
    ledger.record(report("agents", "a2", usageTotals(0.2)));
    ledger.persist();
    ledger.persist();
    ledger.record(report("agents", "a2", usageTotals(0.3)));

    expect(pendingCosts(ledger)).toEqual([["agents", 0.1]]);

    ledger.persist();

    expect(writes).toEqual([
      { id: "a1", cost: 0.1 },
      { id: "a2", cost: 0.2 },
      { id: "a2", cost: 0.1 },
    ]);
  });

  it("keeps the spend pending when a write throws and writes it on a later persist", () => {
    const writes: number[] = [];
    let failing = true;
    const ledger = createLedger((_report, increase) => {
      if (failing) {
        throw new Error("no live session");
      }

      writes.push(increase.cost.total);

      return true;
    });

    ledger.record(report("agents", "a1", usageTotals(0.1)));

    expect(() => ledger.persist()).toThrow("no live session");
    expect(pendingCosts(ledger)).toEqual([["agents", 0.1]]);

    failing = false;
    ledger.persist();

    expect(writes).toEqual([0.1]);
    expect(pendingCosts(ledger)).toEqual([]);
  });

  it("tries every item when one write throws, keeps the failed one pending and rethrows its error", () => {
    const writes: string[] = [];
    const ledger = createLedger((written) => {
      if (written.id === "a1") {
        throw new Error("disk full");
      }

      writes.push(written.id);

      return true;
    });

    ledger.record(report("agents", "a1", usageTotals(0.1)));
    ledger.record(report("agents", "a2", usageTotals(0.2)));

    expect(() => ledger.persist()).toThrow("disk full");
    expect(writes).toEqual(["a2"]);
    expect(pendingCosts(ledger)).toEqual([["agents", 0.1]]);
  });

  it("keeps an item pending without throwing when its write reports it did not happen", () => {
    const writes: string[] = [];
    let reachable = false;
    const ledger = createLedger((written) => {
      if (!reachable && written.id === "a1") {
        return false;
      }

      writes.push(written.id);

      return true;
    });

    ledger.record(report("agents", "a1", usageTotals(0.1)));
    ledger.record(report("agents", "a2", usageTotals(0.2)));
    ledger.persist();

    expect(writes).toEqual(["a2"]);
    expect(pendingCosts(ledger)).toEqual([["agents", 0.1]]);

    reachable = true;
    ledger.persist();

    expect(writes).toEqual(["a2", "a1"]);
    expect(pendingCosts(ledger)).toEqual([]);
  });
});
