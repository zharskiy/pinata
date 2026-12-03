import { randomBytes } from "node:crypto";
import { chmodSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { link, open, rename, rm, stat } from "node:fs/promises";
import { hasErrorCode } from "./errors.ts";

export type AtomicWriteOptions = { mode?: number };

const MODE_BITS = 0o7777;

const temporaryPathOf = (path: string) => `${path}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;

const modeOrKept = async (path: string, mode: number | undefined) =>
  mode ??
  stat(path).then(
    (existing) => existing.mode & MODE_BITS,
    () => undefined,
  );

const modeOrKeptSync = (path: string, mode: number | undefined) => {
  if (mode !== undefined) {
    return mode;
  }

  const existing = statSync(path, { throwIfNoEntry: false });

  return existing === undefined ? undefined : existing.mode & MODE_BITS;
};

const writeAndSync = async (path: string, data: string | Uint8Array, mode: number | undefined) => {
  const handle = await open(path, "wx", mode);

  try {
    await handle.writeFile(data);

    if (mode !== undefined) {
      await handle.chmod(mode);
    }

    await handle.sync();
  } finally {
    await handle.close();
  }
};

const removeQuietly = (path: string) => {
  try {
    rmSync(path, { force: true });
  } catch {}
};

const linkUnlessTaken = (temporary: string, path: string) =>
  link(temporary, path).then(
    () => true,
    (error: unknown) => {
      if (hasErrorCode(error, "EEXIST")) {
        return false;
      }

      throw error;
    },
  );

export const writeFileAtomic = async (
  path: string,
  data: string | Uint8Array,
  options: AtomicWriteOptions = {},
) => {
  const temporary = temporaryPathOf(path);

  try {
    await writeAndSync(temporary, data, await modeOrKept(path, options.mode));

    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined);

    throw error;
  }
};

export const writeFileAtomicSync = (
  path: string,
  data: string | Uint8Array,
  options: AtomicWriteOptions = {},
) => {
  const temporary = temporaryPathOf(path);

  try {
    const mode = modeOrKeptSync(path, options.mode);

    writeFileSync(temporary, data, { flag: "wx", mode });

    if (mode !== undefined) {
      chmodSync(temporary, mode);
    }

    renameSync(temporary, path);
  } catch (error) {
    removeQuietly(temporary);

    throw error;
  }
};

export const createFileAtomic = async (
  path: string,
  data: string | Uint8Array,
  options: AtomicWriteOptions = {},
) => {
  const temporary = temporaryPathOf(path);

  try {
    await writeAndSync(temporary, data, options.mode);

    return await linkUnlessTaken(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
};
