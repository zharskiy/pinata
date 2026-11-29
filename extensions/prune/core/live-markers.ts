import { lstatSync, mkdirSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import type { SessionInfo } from "../../../platform/pi-adapter/index.ts";
import { isPlainObject } from "../../../platform/shared/index.ts";
import {
  folderMarkerOf,
  readFolderMarkers,
  removeMarker,
  type Side,
  writeFolderMarker,
} from "./folder-markers.ts";
import { pathKey } from "./path-key.ts";
import { pooled } from "./pool.ts";
import { entriesIn } from "./real-dirs.ts";
import { NAMESPACE } from "./settings.ts";

const MARKER_EXT = ".json";

export type Live = { ids: Set<string>; files: Set<string>; dead: string[] };

type Current = Pick<SessionInfo, "agentDir" | "id" | "file" | "parentSession">;

export type Liveness = { isAlive: (pid: number) => boolean; side: Side };

type Marker = { id: string; pid: number; file?: unknown; parentSession?: unknown };

export const liveDir = (agentDir: string) => join(agentDir, NAMESPACE, "live");

const writeMarker = (path: string, info: Current) => {
  const temp = `${path}.tmp`;
  const marker = {
    id: info.id,
    pid: process.pid,
    file: info.file ?? null,
    parentSession: info.parentSession ?? null,
  };

  try {
    mkdirSync(dirname(path), { recursive: true });

    if (!lstatSync(dirname(path)).isDirectory()) {
      return false;
    }

    writeFileSync(temp, JSON.stringify(marker));
    renameSync(temp, path);

    return true;
  } catch {
    removeMarker(temp);

    return false;
  }
};

const real = (path: string) => {
  try {
    return realpathSync(path);
  } catch {
    return undefined;
  }
};

const swept = (file: string, agentDir: string, sessionDir: string | undefined) => {
  const folder = isAbsolute(file) ? real(dirname(file)) : undefined;

  if (!folder) {
    return false;
  }

  return (
    dirname(folder) === real(join(agentDir, "sessions")) ||
    (sessionDir !== undefined && folder === real(sessionDir))
  );
};

const folderMarkers = (
  file: string | undefined,
  info: Current,
  side: Side,
  sessionDir: string | undefined,
) => (file && swept(file, info.agentDir, sessionDir) ? [folderMarkerOf(side, file)] : []);

const markerPaths = (info: Current, side: Side, sessionDir: string | undefined) => ({
  central: side.launch ? [] : [join(liveDir(info.agentDir), `${info.id}.${process.pid}${MARKER_EXT}`)],
  own: folderMarkers(info.file, info, side, sessionDir),
  parent: folderMarkers(info.parentSession, info, side, sessionDir),
});

type Owner = { markers?: string[] };

export const claimMarkers = (owner: Owner, info: Current, side: Side, sessionDir?: string) => {
  const wanted = markerPaths(info, side, sessionDir);
  const failed = [
    ...wanted.central.filter((path) => !writeMarker(path, info)),
    ...wanted.own.filter((path) => !writeFolderMarker(path)),
  ];
  const parents = wanted.parent.filter(writeFolderMarker);
  const next = [...wanted.central, ...wanted.own].filter((path) => !failed.includes(path)).concat(parents);
  const previous = owner.markers ?? [];

  previous.filter((path) => !next.includes(path)).forEach(removeMarker);
  owner.markers = next;

  return failed.length > 0 ? `${dirname(failed[0])}: cannot write the liveness marker` : undefined;
};

export const releaseMarkers = (owner: Owner) => {
  owner.markers?.forEach(removeMarker);
  owner.markers = [];
};

export const pidAlive = (pid: number) => {
  try {
    process.kill(pid, 0);

    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
};

const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const readMarker = async (path: string) => ({
  path,
  data: parsed(await readFile(path, "utf8").catch(() => "")),
});

const paths = (owner: { file?: unknown; parentSession?: unknown }) =>
  [owner.file, owner.parentSession].filter((path): path is string => typeof path === "string").map(pathKey);

export const isLive = (live: Live, id: string | undefined, file: string) =>
  (id !== undefined && live.ids.has(id)) || live.files.has(pathKey(file));

const readCentral = async (agentDir: string, isAlive: (pid: number) => boolean) => {
  const dir = liveDir(agentDir);
  const entries = await entriesIn(dir);

  if (!entries) {
    return undefined;
  }

  const files = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(MARKER_EXT))
    .map((entry) => join(dir, entry.name));
  const markers = await pooled(files, readMarker, 1);

  const live = (data: unknown): data is Marker =>
    isPlainObject(data) && typeof data.id === "string" && typeof data.pid === "number" && isAlive(data.pid);

  const checked = markers.map(({ path, data }) => ({ path, marker: live(data) ? data : undefined }));

  return {
    alive: checked.flatMap(({ marker }) => (marker ? [marker] : [])),
    dead: checked.filter(({ marker }) => !marker).map(({ path }) => path),
  };
};

export const readLive = async (
  current: Current,
  folders: readonly string[],
  liveness: Liveness,
): Promise<Live | undefined> => {
  const central = liveness.side.launch
    ? { alive: [], dead: [] }
    : await readCentral(current.agentDir, liveness.isAlive);

  if (!central) {
    return undefined;
  }

  const marked = await readFolderMarkers(folders, liveness.side, liveness.isAlive);

  if (!marked) {
    return undefined;
  }

  return {
    ids: new Set([current.id, ...central.alive.map((marker) => marker.id)]),
    files: new Set([...paths(current), ...central.alive.flatMap(paths), ...marked.files.map(pathKey)]),
    dead: [...central.dead, ...marked.dead],
  };
};
