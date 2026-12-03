import { DOT, formatMoney, type SessionCost } from "../../../platform/shared/index.ts";

export const footerText = (cost: SessionCost) => {
  if (cost.parts.length === 0) {
    return undefined;
  }

  const suffix = cost.subscription ? " (sub)" : "";

  const parts = [
    ...cost.parts.map((part) => `${part.label} ${formatMoney(part.cost)}`),
    `total ${formatMoney(cost.total.cost)}`,
  ];

  return `${parts.join(DOT)}${suffix}`;
};
