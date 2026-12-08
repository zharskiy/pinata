import { randomBytes } from "node:crypto";
import { chmod, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFileAtomic, writeFileAtomic, writeFileAtomicSync } from "../index.ts";

vi.mock("node:crypto", async (original) => {
  const actual = await original<typeof import("node:crypto")>();

  return { ...actual, randomBytes: vi.fn(actual.randomBytes) };
});

const state: { dir?: string } = {};

beforeEach(async () => {
  state.dir = await mkdtemp(join(tmpdir(), "pi-test-helpers-atomic-"));
});

afterEach(async () => {
  const made = state.dir;

  delete state.dir;

  if (made !== undefined) {
    await rm(made, { recursive: true, force: true });
  }
});

const dirOf = () => {
  if (state.dir === undefined) {
    throw new Error("no temp dir made for this test");
  }

  return state.dir;
};

const takeNextTemporaryName = async (path: string) => {
  const suffix = Buffer.from([0xab, 0xcd, 0xef, 0x01]);
  const temporary = `${path}.${process.pid}.${suffix.toString("hex")}.tmp`;

  vi.mocked(randomBytes).mockImplementationOnce(() => suffix);

  await writeFile(temporary, "another writer");

  return temporary;
};

const modeOf = async (path: string) => (await stat(path)).mode & 0o777;

describe.each([
  ["writeFileAtomic", writeFileAtomic],
  [
    "writeFileAtomicSync",
    async (...args: Parameters<typeof writeFileAtomicSync>) => writeFileAtomicSync(...args),
  ],
])("%s", (_name, write) => {
  it("writes the content", async () => {
    const path = join(dirOf(), "file.txt");

    await write(path, "hello");

    expect(await readFile(path, "utf8")).toBe("hello");
  });

  it("applies a given mode and leaves no temp file", async () => {
    const path = join(dirOf(), "secret");

    await writeFile(path, "old", { mode: 0o644 });

    await write(path, Buffer.from("new"), { mode: 0o600 });

    expect(await readFile(path, "utf8")).toBe("new");
    expect(await modeOf(path)).toBe(0o600);
    expect(await readdir(dirOf())).toEqual(["secret"]);
  });

  it("keeps the mode of the file it replaces when no mode is given", async () => {
    const path = join(dirOf(), "kept");

    await writeFile(path, "old");

    await chmod(path, 0o640);

    await write(path, "new");

    expect(await modeOf(path)).toBe(0o640);
  });

  it("throws the original error and cleans up", async () => {
    const blocker = join(dirOf(), "file");

    await writeFile(blocker, "");

    await expect(write(join(blocker, "child"), "x")).rejects.toMatchObject({ code: "ENOTDIR" });
    expect(await readdir(dirOf())).toEqual(["file"]);
  });
});

describe.each([
  ["writeFileAtomic", writeFileAtomic],
  [
    "writeFileAtomicSync",
    async (...args: Parameters<typeof writeFileAtomicSync>) => writeFileAtomicSync(...args),
  ],
  ["createFileAtomic", createFileAtomic],
])("%s when its temp name is taken", (_name, write) => {
  it("fails with EEXIST and leaves the other writer's file alone", async () => {
    const path = join(dirOf(), "target");
    const temporary = await takeNextTemporaryName(path);

    await expect(write(path, "mine")).rejects.toMatchObject({ code: "EEXIST" });
    expect(await readFile(temporary, "utf8")).toBe("another writer");
    expect(await readdir(dirOf())).toEqual([basename(temporary)]);
  });
});

describe("createFileAtomic", () => {
  it("creates a missing file and leaves an existing one alone", async () => {
    const path = join(dirOf(), "token");

    expect(await createFileAtomic(path, "first", { mode: 0o600 })).toBe(true);
    expect(await createFileAtomic(path, "second")).toBe(false);
    expect(await readFile(path, "utf8")).toBe("first");
    expect(await modeOf(path)).toBe(0o600);
    expect(await readdir(dirOf())).toEqual(["token"]);
  });
});
