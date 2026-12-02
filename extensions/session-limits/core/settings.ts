import {
  type ContextBudget,
  MAX_BUDGET_TOKENS,
  type SettingsSchema,
  WORKING_CONTEXT,
} from "../../../platform/shared/index.ts";

export const NAMESPACE = "pi-session-limits";

export const SETTINGS_FILE = `${NAMESPACE}.json`;

export type Limits = { softRatio: number; hardRatio: number; softTokens: number; hardTokens: number };

const ratio = { type: "number", min: 0, max: 1, minExclusive: true } as const;

const tokens = { type: "number", min: 0, max: MAX_BUDGET_TOKENS, minExclusive: true } as const;

export const limitsSchema: Required<SettingsSchema<Limits>> = {
  softRatio: ratio,
  hardRatio: ratio,
  softTokens: tokens,
  hardTokens: tokens,
};

export const DEFAULT_LIMITS: Limits = {
  softRatio: 0.45,
  hardRatio: 0.6,
  softTokens: 125_000,
  hardTokens: 175_000,
};

export const contextBudget = (limits: Limits): ContextBudget => ({
  label: WORKING_CONTEXT,
  warn: { ratio: limits.softRatio, tokens: limits.softTokens },
  request: { ratio: limits.hardRatio, tokens: limits.hardTokens },
});
