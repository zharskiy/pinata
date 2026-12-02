import type { ContextSnapshot, Host, ModelInfo } from "../../../platform/pi-adapter/index.ts";
import {
  budgetLimit,
  type ContextBudget,
  HINT_STATUS_PREFIX,
  type LimitLevel,
  limitLevel,
  MIRROR_STATUS_PREFIX,
  type SessionCost,
  sessionCacheHit,
} from "../../../platform/shared/index.ts";

export type FooterState = {
  context: ContextSnapshot;
  model: ModelInfo | undefined;
  thinking: string;
  cycleKey: string;
  cwd: string;
  sessionName: string | undefined;
  cost: SessionCost | undefined;
  cache: number | undefined;
  budget: ContextBudget | undefined;
};

export const footerState = (
  host: Host,
  cwd: string,
  cycleKey: string,
  cost: SessionCost | undefined,
  budget: ContextBudget | undefined,
): FooterState => ({
  context: host.context(),
  model: host.model(),
  thinking: host.thinkingLevel(),
  cycleKey,
  cwd,
  sessionName: host.sessionName(),
  cost,
  cache: sessionCacheHit(host.mainRequestUsage()),
  budget,
});

export const folderName = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

const statusTexts = (statuses: ReadonlyMap<string, string>, keep: (key: string) => boolean) =>
  Array.from(statuses)
    .filter(([key]) => keep(key))
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([, text]) => text.replace(/\s+/g, " ").trim())
    .filter((text) => text.length > 0);

export const statusLines = (statuses: ReadonlyMap<string, string>): string[] =>
  statusTexts(
    statuses,
    (key) => !key.startsWith(HINT_STATUS_PREFIX) && !key.startsWith(MIRROR_STATUS_PREFIX),
  );

export const hintTexts = (statuses: ReadonlyMap<string, string>): string[] =>
  statusTexts(statuses, (key) => key.startsWith(HINT_STATUS_PREFIX));

export type ContextBase = { base: number; label?: string; level?: LimitLevel };

export const contextBase = ({ context, budget }: FooterState): ContextBase => {
  const limit = budget && budgetLimit(context.window, budget);

  return limit
    ? { base: limit.request, label: budget.label, level: limitLevel(context.tokens, limit) }
    : { base: context.window };
};
