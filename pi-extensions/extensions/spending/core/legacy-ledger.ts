import { isPlainObject } from "../../../../shared/helpers/index.ts";
import type { Host } from "../../../platform/pi-adapter/index.ts";
import { parseUsageReport, type UsageReport } from "../../../platform/shared/index.ts";

const LEDGER_ENTRY = "pi-spending:usage";

const ANY_MODEL = "legacy/ledger";

const parseFigure = (data: unknown) =>
  isPlainObject(data) ? parseUsageReport({ model: ANY_MODEL, ...data }) : undefined;

const isMarker = ({ source, id }: UsageReport) => source === "continuation" && id === "continuation";

/** @deprecated Remove after 2027-01-05: reads the pi-spending:usage ledger of sessions written before pi usage entries. */
export const legacyLedger = (host: Host, file?: string): UsageReport[] => {
  const reports = host
    .readEntries<unknown>(LEDGER_ENTRY, file)
    .map(parseFigure)
    .filter((report) => report !== undefined);
  const own = reports.slice(reports.findLastIndex(isMarker) + 1);

  return Array.from(
    new Map(own.map((report) => [JSON.stringify([report.source, report.id]), report])).values(),
  );
};
