import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SessionInfo } from "../../../../platform/pi-adapter/index.ts";
import { handoffPath, projectPath } from "../../../../platform/shared/index.ts";

export const NAMESPACE = "pi-subagents";

export const MANIFEST_FILE = "manifest.json";

export type RunCleanup = "removed" | "branch kept" | "kept";

export type RunManifest = {
  predecessorId: string | undefined;
  successorId: string | undefined;
  worktree: { cleanup?: RunCleanup } | undefined;
};

const sessionStem = (file: string) => file.replace(/\.jsonl$/, "");

const fallbackStem = (info: Pick<SessionInfo, "agentDir" | "id">) => join(info.agentDir, NAMESPACE, info.id);

export const agentsDirFor = (info: Pick<SessionInfo, "agentDir" | "id" | "file">) =>
  join(info.file ? sessionStem(info.file) : fallbackStem(info), "agents");

export const handoffPathFor = (info: SessionInfo, agentId: string) => handoffPath(info.id, { agentId });

export const userAgentsDir = (info: Pick<SessionInfo, "agentDir">) => join(info.agentDir, "agents");

export const projectAgentsDir = (info: Pick<SessionInfo, "cwd">) => projectPath(info.cwd, "agents");

export const readPrompt = (root: string, file: string) =>
  readFileSync(join(root, "prompts", file), "utf8").trim();
