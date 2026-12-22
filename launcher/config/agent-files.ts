import { isSecretDirName, isSecretFileName } from "../shared/index.ts";
import { isNeverWrittenFile, SETTINGS_FILE_NAME, writeBackFileProblem } from "./write-back-table.ts";

const PLAIN_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

export const PI_AGENT_ENTRIES = [
  "prompts",
  "skills",
  "themes",
  "extensions",
  "AGENTS.md",
  "SYSTEM.md",
  "keybindings.json",
] as const;

const HELD_BACK = ["sessions", "pinata", "bin", "tools", "agents-skills"];

const lowered = (names: readonly string[]) => names.map((name) => name.toLowerCase());

export const agentFileProblem = (name: string) => {
  if (!PLAIN_NAME.test(name)) {
    return "must be one file or folder name of the agent folder: letters, digits, ., _ and -, not starting with . or -";
  }

  const lower = name.toLowerCase();

  if (isNeverWrittenFile(lower) || HELD_BACK.includes(lower)) {
    return "is never copied into the sandbox";
  }

  if (isSecretFileName(name) || isSecretDirName(name)) {
    return "looks like a secret and is never copied into the sandbox";
  }

  if (lower === SETTINGS_FILE_NAME) {
    return "is always copied into the sandbox";
  }

  if (writeBackFileProblem(lower) === undefined) {
    return "is a settings file; list it in writeBack.add";
  }

  return lowered(PI_AGENT_ENTRIES).includes(lower) ? "is always copied into the sandbox" : undefined;
};
