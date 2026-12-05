export type UsageTotals = {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  totalTokens: number;
  cost: { input: number; output: number; cacheRead: number; cacheWrite: number; total: number };
};

export const emptyUsage = (): UsageTotals => ({
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
});

const fieldWise =
  (combine: (left: number, right: number) => number) =>
  (left: UsageTotals, right: UsageTotals): UsageTotals => ({
    input: combine(left.input, right.input),
    output: combine(left.output, right.output),
    cacheRead: combine(left.cacheRead, right.cacheRead),
    cacheWrite: combine(left.cacheWrite, right.cacheWrite),
    totalTokens: combine(left.totalTokens, right.totalTokens),
    cost: {
      input: combine(left.cost.input, right.cost.input),
      output: combine(left.cost.output, right.cost.output),
      cacheRead: combine(left.cost.cacheRead, right.cost.cacheRead),
      cacheWrite: combine(left.cost.cacheWrite, right.cost.cacheWrite),
      total: combine(left.cost.total, right.cost.total),
    },
  });

export const addUsage = fieldWise((left, right) => left + right);

export const subtractUsage = fieldWise((left, right) => left - right);
