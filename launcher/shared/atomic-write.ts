import { randomBytes } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import {
  type AtomicWriteOptions,
  createFileAtomic,
  errorMessage,
  readTextOrUndefined,
  writeFileAtomic,
} from "../../helpers/index.ts";
import { LauncherError } from "./errors.ts";

const PRIVATE_FILE_MODE = 0o600;

const PRIVATE_DIR_MODE = 0o700;

const failureAt = (path: string) => (error: unknown) => {
  throw new LauncherError(`${path}: ${errorMessage(error)}`, undefined, { cause: error });
};

export const writeLauncherFile = (
  path: string,
  data: string | Uint8Array,
  options: AtomicWriteOptions = {},
) =>
  mkdir(dirname(path), { recursive: true })
    .then(() => writeFileAtomic(path, data, options))
    .catch(failureAt(path));

const HEX_PATTERN = (bytes: number) => new RegExp(`^[0-9a-f]{${bytes * 2}}$`);

const readHexFile = async (path: string, pattern: RegExp) => {
  const text = (await readTextOrUndefined(path)) ?? "";

  return pattern.test(text) ? text : undefined;
};

const createHexFile = async (path: string, pattern: RegExp, bytes: number) => {
  const value = randomBytes(bytes).toString("hex");

  await mkdir(dirname(path), { recursive: true, mode: PRIVATE_DIR_MODE });

  if (await createFileAtomic(path, value, { mode: PRIVATE_FILE_MODE }).catch(failureAt(path))) {
    return value;
  }

  const raced = await readHexFile(path, pattern);

  if (raced !== undefined) {
    return raced;
  }

  await writeLauncherFile(path, value, { mode: PRIVATE_FILE_MODE });

  return value;
};

export const ensureRandomHexFile = async (path: string, bytes: number): Promise<string> => {
  const pattern = HEX_PATTERN(bytes);

  return (await readHexFile(path, pattern)) ?? createHexFile(path, pattern, bytes);
};
