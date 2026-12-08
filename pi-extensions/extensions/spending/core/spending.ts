import { basename } from "node:path";
import { isFiniteNumber, isPlainObject } from "../../../../shared/helpers/index.ts";
import type { Host, UsageTotals } from "../../../platform/pi-adapter/index.ts";
import { parseUsageReport, type SessionCost } from "../../../platform/shared/index.ts";
import { createLedger } from "./ledger.ts";
import { legacyLedger } from "./legacy-ledger.ts";

export const NAMESPACE = "pi-spending";

const MAIN_OFFSET_ENTRY = `${NAMESPACE}:main-offset`;

const MAIN_TOKENS_OFFSET_ENTRY = `${NAMESPACE}:main-tokens-offset`;

const SOURCES_OFFSET_ENTRY = `${NAMESPACE}:sources-offset`;

const KIND_PREFIX = `${NAMESPACE}:`;

const MAIN_LABEL = "main";

const chargeable = (usage: UsageTotals) => usage.input + usage.output + usage.cacheRead + usage.cacheWrite;

type Spend = SessionCost["total"];

type Part = SessionCost["parts"][number];

const partOf = (label: string, usage: UsageTotals): Part => ({
  label,
  cost: usage.cost.total,
  tokens: chargeable(usage),
});

const isPart = (value: unknown): value is Part =>
  isPlainObject(value) &&
  typeof value.label === "string" &&
  isFiniteNumber(value.cost) &&
  isFiniteNumber(value.tokens);

const labelOf = (kind: string | undefined) =>
  kind?.startsWith(KIND_PREFIX) ? kind.slice(KIND_PREFIX.length) : MAIN_LABEL;

const sessionSpend = (spends: readonly Spend[]): Spend => ({
  cost: spends.reduce((sum, spend) => sum + spend.cost, 0),
  tokens: spends.reduce((sum, spend) => sum + spend.tokens, 0),
});

const sumByLabel = (parts: readonly Part[]): Part[] =>
  Array.from(new Set(parts.map(({ label }) => label)), (label) => ({
    label,
    ...sessionSpend(parts.filter((part) => part.label === label)),
  }));

const negated = ({ label, cost, tokens }: Part): Part => ({ label, cost: -cost, tokens: -tokens });

export const createSpending = (host: Host) => {
  const ledger = createLedger((report, usage) => {
    host.appendUsage(KIND_PREFIX + report.source, report.model, usage);
  });

  const lastEntry = (customType: string, file?: string) => host.readEntries<unknown>(customType, file).at(-1);

  const lastOffset = (customType: string, file?: string) => {
    const value = lastEntry(customType, file);

    return isFiniteNumber(value) ? value : 0;
  };

  const offsets = (file?: string): Part[] => {
    const sources = lastEntry(SOURCES_OFFSET_ENTRY, file);

    return [
      {
        label: MAIN_LABEL,
        cost: lastOffset(MAIN_OFFSET_ENTRY, file),
        tokens: lastOffset(MAIN_TOKENS_OFFSET_ENTRY, file),
      },
      ...(Array.isArray(sources) ? sources.filter(isPart) : []),
    ];
  };

  const recorded = (file?: string): Part[] => [
    ...Array.from(host.sessionUsage(file), ([kind, usage]) => partOf(labelOf(kind), usage)),
    ...legacyLedger(host, file).map(({ source, usage }) => partOf(source, usage)),
  ];

  const readParent = (parent: string) => {
    try {
      return [...offsets(parent), ...recorded(parent)];
    } catch {
      return undefined;
    }
  };

  const inherit = (parent: string) => {
    const previous = readParent(parent);

    if (!previous) {
      host.ui.notify(
        `${NAMESPACE}: could not read the parent session ${basename(parent)}; totals cover this session only`,
        "warning",
      );
      return;
    }

    const [main, ...sources] = sumByLabel([...previous, ...recorded().map(negated)]);

    host.appendEntry(MAIN_OFFSET_ENTRY, main.cost);
    host.appendEntry(MAIN_TOKENS_OFFSET_ENTRY, main.tokens);
    host.appendEntry(SOURCES_OFFSET_ENTRY, sources);
  };

  const record = (data: unknown) => {
    const report = parseUsageReport(data);

    if (!report || !ledger.record(report)) {
      return false;
    }

    if (host.isIdle()) {
      ledger.persist();
    }

    return true;
  };

  const sessionCost = (): SessionCost => {
    const unpersisted = ledger.pending().map(({ source, usage }) => partOf(source, usage));
    const [main, ...sources] = sumByLabel([...offsets(), ...recorded(), ...unpersisted]);
    const parts = [main, ...sources.sort((left, right) => left.label.localeCompare(right.label))];

    return {
      total: sessionSpend(parts),
      parts: sources.some((source) => source.cost > 0) ? parts : [],
      subscription: host.session().subscription,
    };
  };

  return { inherit, record, sessionCost, persist: ledger.persist };
};
