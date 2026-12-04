import { closeSync, constants, lstatSync, mkdirSync, openSync, rmSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { hasErrorCode, PRIVATE_FILE_MODE } from "../../helpers/index.ts";
import { pooled } from "./pool.ts";
import { unlinked } from "./real-dirs.ts";

export const MARKERS_DIR = ".pi-prune";

export type Side = { launch?: string };

type Found = { files: string[]; foreign: string[]; dead: string[] };

export const removeMarker = (path: string) => {
  try {
    if (unlinked(dirname(path))) {
      rmSync(path, { force: true });
    }
  } catch {
    return;
  }
};

const sideName = (side: Side) => (side.launch ? "sandbox" : "host");

export const folderMarkerOf = (side: Side, file: string) => {
  const name = [side.launch, process.pid, basename(file)].filter((part) => part !== undefined).join(".");

  return join(dirname(file), MARKERS_DIR, sideName(side), name);
};

const makeDir = (dir: string) => {
  try {
    mkdirSync(dir);
  } catch (error) {
    if (!hasErrorCode(error, "EEXIST")) {
      throw error;
    }
  }
};

const ownDir = (dir: string) => {
  makeDir(dir);

  if (!lstatSync(dir).isDirectory()) {
    throw new Error(`${dir}: not a folder`);
  }
};

const isRegularFile = (path: string) => {
  try {
    return lstatSync(path).isFile();
  } catch {
    return false;
  }
};

export const writeFolderMarker = (path: string) => {
  const flags = constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY;

  try {
    ownDir(dirname(dirname(path)));
    ownDir(dirname(path));
    closeSync(openSync(path, flags, PRIVATE_FILE_MODE));

    return true;
  } catch (error) {
    return hasErrorCode(error, "EEXIST") && isRegularFile(path);
  }
};

export const writeSessionMarker = (path: string) => {
  const folder = dirname(dirname(dirname(path)));

  try {
    makeDir(dirname(folder));
    makeDir(folder);
  } catch {
    return false;
  }

  return writeFolderMarker(path);
};

type Kind = "host" | "sandbox";

const NAMES: Record<Kind, RegExp> = {
  host: /^(?<pid>\d+)\.(?<base>.+\.jsonl)$/,
  sandbox: /^(?<launch>[\w-]+)\.(?<pid>\d+)\.(?<base>.+\.jsonl)$/,
};

const listSide = async (dir: string) => {
  try {
    return unlinked(dir) ? await readdir(dir, { withFileTypes: true }) : undefined;
  } catch (error) {
    return hasErrorCode(error, "ENOENT") ? [] : undefined;
  }
};

const readKind = async (folder: string, kind: Kind, own: Side, isAlive: (pid: number) => boolean) => {
  const dir = join(folder, MARKERS_DIR, kind);
  const entries = await listSide(dir);

  if (!entries) {
    return undefined;
  }
  const mine = (launch: string | undefined) => (kind === "host" ? !own.launch : launch === own.launch);

  return entries.flatMap((entry) => {
    const groups = entry.isFile() ? NAMES[kind].exec(entry.name)?.groups : undefined;

    if (!groups) {
      return [];
    }

    const judged = mine(groups.launch);
    const dead = judged && !isAlive(Number(groups.pid));

    return [{ file: join(folder, groups.base), path: join(dir, entry.name), judged, dead }];
  });
};

export const readFolderMarkers = async (
  folders: readonly string[],
  own: Side,
  isAlive: (pid: number) => boolean,
): Promise<Found | undefined> => {
  const kinds = [...new Set(folders)].flatMap((folder) => [
    { folder, kind: "host" as const },
    { folder, kind: "sandbox" as const },
  ]);
  const read = await pooled(kinds, ({ folder, kind }) => readKind(folder, kind, own, isAlive));

  if (read.some((markers) => !markers)) {
    return undefined;
  }

  const markers = read.flatMap((found) => found ?? []);

  return {
    files: markers.filter(({ judged, dead }) => judged && !dead).map(({ file }) => file),
    foreign: markers.filter(({ judged }) => !judged).map(({ file }) => file),
    dead: markers.filter(({ dead }) => dead).map(({ path }) => path),
  };
};

export const clearLaunchMarkers = async (folder: string, launch: string) => {
  const dir = join(folder, MARKERS_DIR, "sandbox");
  const entries = await listSide(dir);

  if (!entries) {
    return false;
  }

  const paths = entries
    .filter((entry) => entry.isFile() && NAMES.sandbox.exec(entry.name)?.groups?.launch === launch)
    .map((entry) => join(dir, entry.name));

  await pooled(paths, async (path) => removeMarker(path));

  return true;
};
