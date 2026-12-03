import { randomUUID } from "node:crypto";
import * as fsNamespace from "node:fs";
import fs, { existsSync, mkdtempSync, realpathSync, rmdirSync, rmSync } from "node:fs";
import { rmdir as rmdirPromise, rm as rmPromise } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { guardRecursiveRemovals } from "../removal-guard.ts";

type Removal = (path: string) => Promise<unknown>;

const RECURSIVE = { recursive: true, force: true };

const RMDIR_RECURSIVE = { recursive: true } as never;

const callback = (remove: (path: string, options: never, done: (error: Error | null) => void) => void) => {
  return (path: string) =>
    new Promise<void>((done, fail) => {
      remove(path, RECURSIVE as never, (error) => (error ? fail(error) : done()));
    });
};

const rmForms: Record<string, Removal> = {
  "named rmSync": async (path) => rmSync(path, RECURSIVE),
  "default fs.rmSync": async (path) => fs.rmSync(path, RECURSIVE),
  "namespace rmSync": async (path) => fsNamespace.rmSync(path, RECURSIVE),
  "fs.rm callback": callback(fs.rm as never),
  "fs/promises rm": (path) => rmPromise(path, RECURSIVE),
  "fs.promises.rm": (path) => fs.promises.rm(path, RECURSIVE),
};

const rmdirForms: Record<string, Removal> = {
  "named rmdirSync": async (path) => rmdirSync(path, RMDIR_RECURSIVE),
  "fs.rmdir callback": callback(fs.rmdir as never),
  "fs/promises rmdir": (path) => rmdirPromise(path, RMDIR_RECURSIVE),
};

const allForms = { ...rmForms, ...rmdirForms };

const refusal = (path: string) => `Refused a recursive removal of ${resolve(path)}`;

const absentRelative = () => `removal-guard-absent-${randomUUID()}`;

const absentBesideTemp = () => join(dirname(tmpdir()), `removal-guard-absent-${randomUUID()}`);

const fakeModules = () => {
  const removed: unknown[] = [];
  const record = (...args: unknown[]) => {
    removed.push(args[0]);
  };
  const sync = { rm: record, rmSync: record, rmdir: record, rmdirSync: record };
  const promises = { rm: record, rmdir: record };

  guardRecursiveRemovals(sync, promises);

  const forms: Record<string, (path: string) => unknown> = {
    rm: (path) => sync.rm(path, RECURSIVE),
    rmSync: (path) => sync.rmSync(path, RECURSIVE),
    rmdir: (path) => sync.rmdir(path, RMDIR_RECURSIVE),
    rmdirSync: (path) => sync.rmdirSync(path, RMDIR_RECURSIVE),
    "promises.rm": (path) => promises.rm(path, RECURSIVE),
    "promises.rmdir": (path) => promises.rmdir(path, RMDIR_RECURSIVE),
  };

  return { forms, removed, sync };
};

describe("the recursive removal guard on node's fs", () => {
  it.each(Object.entries(allForms))("refuses %s outside the temp dir", async (_, remove) => {
    const relative = absentRelative();
    const outside = absentBesideTemp();

    await expect(async () => remove(relative)).rejects.toThrow(refusal(relative));
    await expect(async () => remove(outside)).rejects.toThrow(refusal(outside));
  });

  it.each(Object.entries(rmForms))("lets %s remove a folder made by mkdtemp", async (_, remove) => {
    const dir = mkdtempSync(join(tmpdir(), "removal-guard-"));

    await remove(dir);

    expect(existsSync(dir)).toBe(false);
  });

  it("refuses a call made through a mocked node:fs's actual functions", async () => {
    vi.doMock("node:fs", async (original) => {
      const actual = await original<typeof import("node:fs")>();

      return { ...actual, rmSync: vi.fn(actual.rmSync) };
    });

    const mocked = await import("node:fs");
    const relative = absentRelative();

    expect(vi.isMockFunction(mocked.rmSync)).toBe(true);
    expect(() => mocked.rmSync(relative, RECURSIVE)).toThrow(refusal(relative));

    vi.doUnmock("node:fs");
  });
});

describe("guardRecursiveRemovals", () => {
  const temp = realpathSync(tmpdir());
  const refused = {
    "the cwd": process.cwd(),
    ".": ".",
    "a relative path": "src",
    "the temp dir": tmpdir(),
    "the real temp dir": temp,
    "an ancestor of the temp dir": dirname(temp),
    "the root": "/",
  };

  it.each(Object.entries(refused))("refuses every form for %s", (_, path) => {
    const { forms, removed } = fakeModules();

    Object.values(forms).forEach((remove) => {
      expect(() => remove(path)).toThrow("Refused a recursive removal");
    });

    expect(removed).toEqual([]);
  });

  it("passes a folder made by mkdtemp through every form", () => {
    const dir = mkdtempSync(join(tmpdir(), "removal-guard-"));
    const { forms, removed } = fakeModules();

    Object.values(forms).forEach((remove) => {
      remove(dir);
    });

    rmdirSync(dir);

    expect(removed).toEqual(Object.keys(forms).map(() => dir));
  });

  it("leaves non-recursive removals alone", () => {
    const { removed, sync } = fakeModules();

    sync.rmSync(".");

    expect(removed).toEqual(["."]);
  });
});
