import { isFiniteNumber, isPlainObject } from "../../../../shared/helpers/index.ts";
import type { UsageTotals } from "../../pi-adapter/index.ts";
import type { ContextBudget } from "../handoff/handoff-limit.ts";

export const BUSY_CHANNEL = "pi:busy";

export const BACKGROUND_WORK_CHANNEL = "pi:background-work";

export const USAGE_CHANNEL = "pi:usage";

export const AWAITING_INPUT_CHANNEL = "pi:awaiting-input";

export const HANDOFF_PENDING_CHANNEL = "pi:handoff-pending";

export const HELD_RESULTS_CHANNEL = "pi:held-results";

type BusySignal = { source: string; busy: boolean };

export type AwaitingInput = { source: string; waiting: boolean; title?: string };

type BackgroundWork = { source: string; count: number };

type HandoffPending = { source: string; pending: boolean };

type HeldResults = { source: string; text: string };

export type UsageReport = { source: string; id: string; usage: UsageTotals; model: string };

const COUNTS = ["input", "output", "cacheRead", "cacheWrite", "totalTokens"] as const;

const COSTS = ["input", "output", "cacheRead", "cacheWrite", "total"] as const;

const isAmount = (value: unknown) => isFiniteNumber(value) && value >= 0;

const isLabel = (value: unknown): value is string => typeof value === "string" && value.length > 0;

const isModelRef = (value: unknown): value is string =>
  isLabel(value) && value.indexOf("/") > 0 && !value.endsWith("/");

const isUsage = (value: unknown): value is UsageTotals => {
  if (!isPlainObject(value) || !isPlainObject(value.cost)) {
    return false;
  }

  const cost = value.cost;

  return COUNTS.every((key) => isAmount(value[key])) && COSTS.every((key) => isAmount(cost[key]));
};

export const parseBusySignal = (data: unknown): BusySignal | undefined => {
  if (!isPlainObject(data) || !isLabel(data.source) || typeof data.busy !== "boolean") {
    return undefined;
  }

  return { source: data.source, busy: data.busy };
};

export const trackBusy = ({ onBusy, onQuiet }: { onBusy: () => void; onQuiet: () => void }) => {
  const sources = new Set<string>();

  const receive = (data: unknown) => {
    const signal = parseBusySignal(data);

    if (!signal) {
      return;
    }

    if (signal.busy) {
      sources.add(signal.source);
      onBusy();
      return;
    }

    if (sources.delete(signal.source) && sources.size === 0) {
      onQuiet();
    }
  };

  return { receive, sources: () => Array.from(sources) };
};

export const parseBackgroundWork = (data: unknown): BackgroundWork | undefined => {
  if (
    !isPlainObject(data) ||
    !isLabel(data.source) ||
    typeof data.count !== "number" ||
    !Number.isInteger(data.count) ||
    data.count < 0
  ) {
    return undefined;
  }

  return { source: data.source, count: data.count };
};

export const parseAwaitingInput = (data: unknown): AwaitingInput | undefined => {
  if (!isPlainObject(data) || !isLabel(data.source) || typeof data.waiting !== "boolean") {
    return undefined;
  }

  if (data.title !== undefined && typeof data.title !== "string") {
    return undefined;
  }

  return {
    source: data.source,
    waiting: data.waiting,
    ...(isLabel(data.title) ? { title: data.title } : {}),
  };
};

export const parseHandoffPending = (data: unknown): HandoffPending | undefined => {
  if (!isPlainObject(data) || !isLabel(data.source) || typeof data.pending !== "boolean") {
    return undefined;
  }

  return { source: data.source, pending: data.pending };
};

export const parseHeldResults = (data: unknown): HeldResults | undefined => {
  if (!isPlainObject(data) || !isLabel(data.source) || !isLabel(data.text)) {
    return undefined;
  }

  return { source: data.source, text: data.text };
};

export const parseUsageReport = (data: unknown): UsageReport | undefined => {
  if (
    !isPlainObject(data) ||
    !isLabel(data.source) ||
    !isLabel(data.id) ||
    !isUsage(data.usage) ||
    !isModelRef(data.model)
  ) {
    return undefined;
  }

  return { source: data.source, id: data.id, usage: data.usage, model: data.model };
};

export const SESSION_COST_CHANNEL = "pi:session-cost";

type Spend = { cost: number; tokens: number };

type CostPart = Spend & { label: string };

export type SessionCost = { total: Spend; parts: CostPart[]; subscription: boolean };

const isSpend = (value: unknown): value is Spend =>
  isPlainObject(value) && isAmount(value.cost) && isAmount(value.tokens);

const isCostPart = (value: unknown): value is CostPart =>
  isPlainObject(value) && isLabel(value.label) && isSpend(value);

export const parseSessionCost = (data: unknown): SessionCost | undefined => {
  if (
    !isPlainObject(data) ||
    !isSpend(data.total) ||
    !Array.isArray(data.parts) ||
    typeof data.subscription !== "boolean"
  ) {
    return undefined;
  }

  if (!data.parts.every(isCostPart)) {
    return undefined;
  }

  return {
    total: { cost: data.total.cost, tokens: data.total.tokens },
    parts: data.parts.map(({ label, cost, tokens }) => ({ label, cost, tokens })),
    subscription: data.subscription,
  };
};

export const CONTEXT_BUDGET_CHANNEL = "pi:context-budget";

export const MAX_BUDGET_TOKENS = 100_000_000;

const isBudgetMark = (value: unknown): value is ContextBudget["warn"] =>
  isPlainObject(value) &&
  isFiniteNumber(value.ratio) &&
  value.ratio > 0 &&
  value.ratio <= 1 &&
  isFiniteNumber(value.tokens) &&
  value.tokens > 0 &&
  value.tokens <= MAX_BUDGET_TOKENS;

export const parseContextBudget = (data: unknown): ContextBudget | undefined => {
  if (
    !isPlainObject(data) ||
    !isLabel(data.label) ||
    !isBudgetMark(data.warn) ||
    !isBudgetMark(data.request)
  ) {
    return undefined;
  }

  return {
    label: data.label,
    warn: { ratio: data.warn.ratio, tokens: data.warn.tokens },
    request: { ratio: data.request.ratio, tokens: data.request.tokens },
  };
};
