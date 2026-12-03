import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { withFileLockIfFree } from "../../shared/index.ts";
import { tempDir } from "../support/temp-dir.ts";

const swap = vi.hoisted(() => ({ path: "" }));

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();

  return {
    ...actual,
    rename: async (from: string, to: string) => {
      if (from !== swap.path || !to.includes(".stale.")) {
        return actual.rename(from, to);
      }

      swap.path = "";

      await actual.rm(from);

      await actual.mkdir(from);

      await actual.rename(from, to);

      await actual.writeFile(from, "");
    },
  };
});

const state = { dir: "" };

beforeEach(async () => {
  state.dir = await tempDir("lock-swap");
});

describe("a stale lock swapped for an old-format directory while it is moved aside", () => {
  it("leaves no moved-aside directory when the lock path is taken again", async () => {
    const lockPath = join(state.dir, "vm.lock");

    await mkdir(state.dir, { recursive: true });

    await writeFile(lockPath, "");

    swap.path = lockPath;

    expect(await withFileLockIfFree(lockPath, async () => "taken")).toEqual({ busy: false, value: "taken" });
    expect(swap.path).toBe("");
    expect(await readdir(state.dir)).toEqual([]);
  });
});
