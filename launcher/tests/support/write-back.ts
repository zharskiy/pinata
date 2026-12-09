import { BUILT_IN_WRITE_BACK, type FileKeys, type WriteBackTable } from "../../config/index.ts";

const jsonKeys = (keys: readonly string[]): FileKeys =>
  Object.fromEntries(keys.map((key) => [key, { type: "json" } as const]));

const EXTENSION_WRITE_BACK: WriteBackTable = {
  "pi-tasks.json": jsonKeys(["maxConcurrent", "maxDepth", "reserveTokens", "agents"]),
  "pi-tone.json": jsonKeys(["style"]),
  "pi-alerts.json": jsonKeys(["channel", "idleDelayMs", "dialogDelayMs"]),
  "pi-limits.json": jsonKeys(["softRatio", "hardRatio", "softTokens", "hardTokens"]),
  "pi-cleanup.json": { days: { type: "enum", values: [0, 7, 30, 60, 90, 180, 365] } },
  "pi-news.json": { seenId: { type: "string" } },
};

export const EXTENSION_FILES = Object.keys(EXTENSION_WRITE_BACK);

export const TEST_WRITE_BACK: WriteBackTable = { ...BUILT_IN_WRITE_BACK, ...EXTENSION_WRITE_BACK };
