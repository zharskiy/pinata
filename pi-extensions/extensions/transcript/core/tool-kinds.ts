import { formatDuration, isPlainObject } from "../../../../shared/helpers/index.ts";
import { formatReadLineRange, type ToolCallView } from "../../../platform/pi-adapter/index.ts";

const SLOW_MS = 5000;

const ENOENT = /ENOENT|no such file or directory/i;

export type Args = Record<string, unknown>;

export const argsOf = (view: ToolCallView): Args => (isPlainObject(view.args) ? view.args : {});

const listed = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !/^\[.*\]$/.test(line));

export const listedCount = (text: string, empty: RegExp) =>
  empty.test(text.trim()) ? 0 : listed(text).length;

export const readRange = (args: Args) => formatReadLineRange(args.offset, args.limit);

export const isMissingFile = (text: string) => ENOENT.test(text);

export const diffText = (view: ToolCallView) => {
  const diff = (view.result?.details as { diff?: unknown } | undefined)?.diff;

  return typeof diff === "string" ? diff : undefined;
};

export const slowDuration = (view: ToolCallView, timedOut: boolean | undefined) => {
  if (view.isPartial || view.result === undefined || timedOut) {
    return undefined;
  }

  const duration =
    view.durationMs !== undefined && view.durationMs >= SLOW_MS ? formatDuration(view.durationMs) : "";

  return duration === "" ? undefined : duration;
};
