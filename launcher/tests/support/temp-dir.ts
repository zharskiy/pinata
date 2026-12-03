import { mkdtempSync } from "node:fs";
import { chmod, lstat, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, afterEach } from "vitest";

const removedAfterTest: string[] = [];
const removedAfterFile: string[] = [];

const removeAll = (dirs: string[]) =>
  Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));

afterEach(() => removeAll(removedAfterTest));

afterAll(() => removeAll(removedAfterFile));

const makeTempDir = (prefix: string, owner: string[]) => {
  const dir = mkdtempSync(join(tmpdir(), `pinata-${prefix}-`));

  owner.push(dir);

  return dir;
};

export const tempDir = (prefix: string) => makeTempDir(prefix, removedAfterTest);

export const fileTempDir = (prefix: string) => makeTempDir(prefix, removedAfterFile);

export const writeText = async (path: string, text: string | Buffer) => {
  await mkdir(dirname(path), { recursive: true });

  await writeFile(path, text);
};

export const writeJson = (path: string, value: unknown) => writeText(path, JSON.stringify(value, null, 2));

export const writeExecutable = async (path: string) => {
  await writeText(path, "#!/bin/sh\nexit 0\n");

  await chmod(path, 0o755);
};

export const exists = (path: string) =>
  lstat(path).then(
    () => true,
    () => false,
  );
