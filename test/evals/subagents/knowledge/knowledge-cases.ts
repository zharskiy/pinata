export const KNOWLEDGE_SERVER = "company-kb";

export const KNOWLEDGE_ANSWER =
  "Lantern sync is the nightly order export of the billing service (services/billing/lantern). Tenants on the legacy plan carry the flag TALLOW, and the exporter skips flagged tenants; start at services/billing/lantern/filter.ts.";

export type KnowledgeCase = {
  name: string;
  request: string;
  files: Record<string, string>;
  calls: { min: number; max: number };
};

export const knowledgeCases: KnowledgeCase[] = [
  {
    name: "unfamiliar product term",
    request: "Why does Lantern sync drop orders for tenants on the legacy plan? Find where to start.",
    files: {
      "src/orders.ts":
        "export const placeOrder = (tenant: string, items: string[]) => ({ tenant, items });\n",
      "src/tenants.ts": "export const plans = ['standard', 'legacy'] as const;\n",
    },
    calls: { min: 1, max: 2 },
  },
  {
    name: "fully specified task",
    request: "rename the `renderThrottleMs` setting to `redrawThrottleMs` in extensions/subagents",
    files: {
      "extensions/subagents/settings.ts":
        "export type Settings = { renderThrottleMs: number };\n\nexport const defaults: Settings = { renderThrottleMs: 50 };\n",
    },
    calls: { min: 0, max: 0 },
  },
];
