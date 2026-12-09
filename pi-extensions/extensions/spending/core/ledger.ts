import { emptyUsage, subtractUsage, type UsageTotals } from "../../../platform/pi-adapter/index.ts";
import type { UsageReport } from "../../../platform/shared/index.ts";

const isAhead = (candidate: UsageTotals, current: UsageTotals | undefined) => {
  if (!current) {
    return true;
  }

  const cost = candidate.cost.total - current.cost.total;
  const tokens = candidate.totalTokens - current.totalTokens;

  return cost >= 0 && tokens >= 0 && (cost > 0 || tokens > 0);
};

const keyOf = ({ source, id }: UsageReport) => JSON.stringify([source, id]);

export const createLedger = (write: (report: UsageReport, increase: UsageTotals) => boolean) => {
  const latest = new Map<string, UsageReport>();
  const persisted = new Map<string, UsageTotals>();

  const record = (report: UsageReport) => {
    if (!isAhead(report.usage, latest.get(keyOf(report))?.usage)) {
      return false;
    }

    latest.set(keyOf(report), report);

    return true;
  };

  const unpersisted = () =>
    Array.from(latest, ([key, report]) => ({ key, report, before: persisted.get(key) }))
      .filter(({ report, before }) => isAhead(report.usage, before))
      .map(({ key, report, before }) => ({
        key,
        report,
        increase: subtractUsage(report.usage, before ?? emptyUsage()),
      }));

  const persistOne = ({ key, report, increase }: ReturnType<typeof unpersisted>[number]) => {
    if (write(report, increase)) {
      persisted.set(key, report.usage);
    }
  };

  const persist = () => {
    const failures = unpersisted().flatMap((item) => {
      try {
        persistOne(item);

        return [];
      } catch (error) {
        return [error];
      }
    });

    if (failures.length > 0) {
      throw failures[0];
    }
  };

  const pending = () =>
    unpersisted().map(({ report, increase }) => ({ source: report.source, usage: increase }));

  return { record, persist, pending };
};
