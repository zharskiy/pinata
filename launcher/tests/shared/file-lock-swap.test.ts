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
    rename: async (...args: Parameters<typeof actual.rename>) => {
      const [from, to] = args;
      const lock = swap.path;

      if (typeof from !== "string" || typeof to !== "string" || from !== lock || !to.includes(".stale.")) {
        return actual.rename(...args);
      }

      swap.path = "";

      await actual.rm(lock);

      await actual.mkdir(lock);

      await actual.rename(lock, to);

      await actual.writeFile(lock, "");
    },
  };
});

const state = { dir: "" };

beforeEach(async () => {
  state.dir = tempDir("lock-swap");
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
