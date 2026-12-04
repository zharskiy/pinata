import { addUsage, emptyUsage, type UsageTotals } from "../../../platform/pi-adapter/index.ts";
import { parseUsageReport, type UsageReport } from "../../../platform/shared/index.ts";

export const USAGE_ENTRY = "pi-spending:usage";

export const CONTINUATION_MARKER: UsageReport = {
  source: "continuation",
  id: "continuation",
  usage: emptyUsage(),
};

type SourceTotal = { source: string; usage: UsageTotals };

const isAhead = (candidate: UsageTotals, current: UsageTotals | undefined) => {
  if (!current) {
    return true;
  }

  const cost = candidate.cost.total - current.cost.total;
  const tokens = candidate.totalTokens - current.totalTokens;

  return cost >= 0 && tokens >= 0 && (cost > 0 || tokens > 0);
};

const isMarker = ({ source, id }: UsageReport) =>
  source === CONTINUATION_MARKER.source && id === CONTINUATION_MARKER.id;

const keyOf = (source: string, id: string) => JSON.stringify([source, id]);

const increase = (after: number, before: number) => Math.max(0, after - before);

const usageSince = (after: UsageTotals, before: UsageTotals): UsageTotals => ({
  input: increase(after.input, before.input),
  output: increase(after.output, before.output),
  cacheRead: increase(after.cacheRead, before.cacheRead),
  cacheWrite: increase(after.cacheWrite, before.cacheWrite),
  totalTokens: increase(after.totalTokens, before.totalTokens),
  cost: {
    input: increase(after.cost.input, before.cost.input),
    output: increase(after.cost.output, before.cost.output),
    cacheRead: increase(after.cost.cacheRead, before.cost.cacheRead),
    cacheWrite: increase(after.cost.cacheWrite, before.cost.cacheWrite),
    total: increase(after.cost.total, before.cost.total),
  },
});

type Change = { key: string; report: UsageReport };

export const createLedger = (
  append: (customType: string, data: unknown) => void,
  mirror: (report: UsageReport, increase: UsageTotals) => void = () => {},
) => {
  const current = new Map<string, UsageReport>();
  const persisted = new Map<string, UsageTotals>();

  const keep = (report: UsageReport) => {
    const key = keyOf(report.source, report.id);

    if (!isAhead(report.usage, current.get(key)?.usage)) {
      return false;
    }

    current.set(key, report);

    return true;
  };

  const changes = (): Change[] =>
    Array.from(current, ([key, report]) => ({ key, report })).filter(({ key, report }) =>
      isAhead(report.usage, persisted.get(key)),
    );

  const write = ({ key, report }: Change) => {
    persisted.set(key, report.usage);
    append(USAGE_ENTRY, report);
  };

  const persist = () => {
    changes().forEach((change) => {
      const added = usageSince(change.report.usage, persisted.get(change.key) ?? emptyUsage());

      write(change);

      if (isAhead(added, emptyUsage())) {
        mirror(change.report, added);
      }
    });
  };

  const adopt = (entries: readonly unknown[], idPrefix: string) => {
    const reports = entries
      .map(parseUsageReport)
      .filter((report): report is UsageReport => report !== undefined);
    const own = reports.slice(reports.findLastIndex(isMarker) + 1);

    return own
      .map((report) => ({ ...report, id: idPrefix + report.id }))
      .filter(keep)
      .map((report) => keyOf(report.source, report.id));
  };

  const absorb = (entries: readonly unknown[], idPrefix = "") => {
    const absorbed = new Set(adopt(entries, idPrefix));

    changes()
      .filter(({ key }) => absorbed.has(key))
      .forEach(write);
  };

  const restore = (entries: readonly unknown[]) => {
    adopt(entries, "");

    current.forEach((report, key) => {
      persisted.set(key, report.usage);
    });
  };

  const totals = (): SourceTotal[] => {
    const bySource = new Map<string, UsageTotals>();

    current.forEach((report) => {
      bySource.set(report.source, addUsage(bySource.get(report.source) ?? emptyUsage(), report.usage));
    });

    return Array.from(bySource, ([source, usage]) => ({ source, usage })).sort((left, right) =>
      left.source.localeCompare(right.source),
    );
  };

  return { record: keep, persist, absorb, restore, totals };
};
