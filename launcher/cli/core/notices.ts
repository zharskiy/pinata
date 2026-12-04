import { readJsonFile, sha256Hex, shortHash, stateLayout, writeJsonFile } from "../../shared/index.ts";
import { type CliDeps, writeLines } from "./deps.ts";

const KEPT = 64;

const HASH_LENGTH = 16;

const hashOf = (line: string) => shortHash(sha256Hex(line), HASH_LENGTH);

const seenOf = (value: unknown) =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];

export const writeOnce = async (deps: CliDeps, stateDir: string, notices: string[]) => {
  const lines = notices.map((notice) => `pinata: ${notice}`);
  const file = stateLayout(stateDir).seen;
  const seen = seenOf(await readJsonFile<unknown>(file).catch(() => undefined));
  const fresh = [...new Set(lines)].filter((line) => !seen.includes(hashOf(line)));

  if (fresh.length === 0) {
    return;
  }

  writeLines(deps.stderr, fresh);

  await writeJsonFile(file, [...seen, ...fresh.map(hashOf)].slice(-KEPT)).catch(() => undefined);
};
