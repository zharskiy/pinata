import { formatTokens, formatWindow } from "../text/format.ts";

type BudgetMark = { ratio: number; tokens: number };

export type ContextBudget = { label: string; warn: BudgetMark; request: BudgetMark };

export type HandoffLimit = { request: number; warn: number };

const markAt = (window: number, mark: BudgetMark) => Math.min(window * mark.ratio, mark.tokens);

export const budgetLimit = (window: number, budget: ContextBudget): HandoffLimit | undefined => {
  if (window <= 0) {
    return undefined;
  }

  return { request: markAt(window, budget.request), warn: markAt(window, budget.warn) };
};

export type LimitLevel = "unknown" | "normal" | "soft" | "hard";

export const limitLevel = (tokens: number | null, limit: HandoffLimit | undefined): LimitLevel => {
  if (tokens === null || !limit) {
    return "unknown";
  }

  if (tokens >= limit.request) {
    return "hard";
  }

  return tokens >= limit.warn ? "soft" : "normal";
};

export const WORKING_CONTEXT = "working context";

export const workingContextText = (tokens: number, request: number) =>
  `${WORKING_CONTEXT} ${formatTokens(tokens)} of ${formatWindow(request)}`;
