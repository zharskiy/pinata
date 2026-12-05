import { randomBytes } from "node:crypto";
import { chmodSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { link, open, rename, rm, stat } from "node:fs/promises";
import { hasErrorCode } from "./errors.ts";
import { MODE_BITS } from "./fs.ts";

export type AtomicWriteOptions = { mode?: number };

const temporaryPathOf = (path: string) => `${path}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;

const TEMPORARY_NAME = /\.(?<pid>\d+)\.[0-9a-f]{8}\.tmp$/;

export const temporaryWriterOf = (name: string) => {
  const pid = TEMPORARY_NAME.exec(name)?.groups?.pid;

  return pid === undefined ? undefined : Number(pid);
};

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

const isTakenByAnother = (error: unknown) => hasErrorCode(error, "EEXIST");

const discardTemporary = async (temporary: string, error: unknown) => {
  if (!isTakenByAnother(error)) {
    await rm(temporary, { force: true }).catch(() => undefined);
  }
};

const discardTemporarySync = (temporary: string, error: unknown) => {
  if (isTakenByAnother(error)) {
    return;
  }

  try {
    rmSync(temporary, { force: true });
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
    await discardTemporary(temporary, error);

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
    discardTemporarySync(temporary, error);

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
  } catch (error) {
    await discardTemporary(temporary, error);

    throw error;
  }

  try {
    return await linkUnlessTaken(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
};
