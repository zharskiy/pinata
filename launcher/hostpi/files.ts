import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { errorMessage, hasErrorCode } from "../../shared/helpers/index.ts";
import { parseJsonObject, strictJson, withoutBom } from "../shared/index.ts";
import type { HostPiFiles, JsonObject } from "./types.ts";

type FileKey = "auth" | "models" | "mcp" | "settings";

interface ReadOutcome {
  value?: JsonObject;
  notice?: string;
}

type JsonOf = (text: string) => string;

const FILES: Array<[FileKey, string, JsonOf]> = [
  ["auth", "auth.json", withoutBom],
  ["models", "models.json", strictJson],
  ["mcp", "mcp.json", withoutBom],
  ["settings", "settings.json", withoutBom],
];

const parseObject = (path: string, text: string, jsonOf: JsonOf): ReadOutcome => {
  const value = parseJsonObject(jsonOf(text));

  return value === undefined ? { notice: `${path}: invalid JSON object, ignored` } : { value };
};

const readObject = async (path: string, jsonOf: JsonOf): Promise<ReadOutcome> => {
  try {
    return parseObject(path, await readFile(path, "utf8"), jsonOf);
  } catch (error) {
    if (hasErrorCode(error, "ENOENT")) {
      return {};
    }

    return { notice: `${path}: ${errorMessage(error)}, ignored` };
  }
};

export const readHostPiFiles = async (agentDir: string): Promise<HostPiFiles> => {
  const outcomes = await Promise.all(
    FILES.map(([, name, jsonOf]) => readObject(join(agentDir, name), jsonOf)),
  );
  const values = Object.fromEntries(FILES.map(([key], index) => [key, outcomes[index]?.value]));
  const notices = outcomes.flatMap((outcome) => (outcome.notice === undefined ? [] : [outcome.notice]));

  return { agentDir, ...values, notices };
};
