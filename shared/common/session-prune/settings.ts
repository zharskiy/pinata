export const NAMESPACE = "pi-prune";

export const SETTINGS_FILE = `${NAMESPACE}.json`;

const MIN_DAYS = 30;

export const INTERVALS = [MIN_DAYS, 60, 90, 180, 365];

export const DEFAULT_DAYS = 180;

export const sweptDays = (days: number) => Math.max(days, MIN_DAYS);

export const DAYS = { type: "number", min: 0, max: 36_500, integer: true } as const;
