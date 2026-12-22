import { join } from "node:path";
import { isPlainObject } from "../../../../shared/helpers/index.ts";

export const RUN_MANIFEST = "manifest.json";

export type RunManifest = {
  predecessorId: string | undefined;
  successorId: string | undefined;
};

export const sessionStem = (file: string) => file.replace(/\.jsonl$/, "");

export const runsDir = (stem: string) => join(stem, "agents");

export const sessionlessStemsRoot = (agentDir: string) => join(agentDir, "pi-agent-runs");

export const runRules = (manifest: unknown) => {
  const run = isPlainObject(manifest) ? manifest : {};

  return {
    links: [run.predecessorId, run.successorId].filter((id): id is string => typeof id === "string"),
  };
};
