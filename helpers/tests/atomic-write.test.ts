import { chmod, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createFileAtomic, writeFileAtomic, writeFileAtomicSync } from "../index.ts";

const state = { dir: "" };
const created: string[] = [];

beforeEach(async () => {
  state.dir = await mkdtemp(join(tmpdir(), "helpers-atomic-"));
  created.push(state.dir);
});

afterEach(async () => {
  await Promise.all(created.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const modeOf = async (path: string) => (await stat(path)).mode & 0o777;

describe.each([
  ["writeFileAtomic", writeFileAtomic],
  [
    "writeFileAtomicSync",
    async (...args: Parameters<typeof writeFileAtomicSync>) => writeFileAtomicSync(...args),
  ],
])("%s", (_name, write) => {
  it("writes the content", async () => {
    const path = join(state.dir, "file.txt");

    await write(path, "hello");

    expect(await readFile(path, "utf8")).toBe("hello");
  });

  it("applies a given mode and leaves no temp file", async () => {
    const path = join(state.dir, "secret");

    await writeFile(path, "old", { mode: 0o644 });

    await write(path, Buffer.from("new"), { mode: 0o600 });

    expect(await readFile(path, "utf8")).toBe("new");
    expect(await modeOf(path)).toBe(0o600);
    expect(await readdir(state.dir)).toEqual(["secret"]);
  });

  it("keeps the mode of the file it replaces when no mode is given", async () => {
    const path = join(state.dir, "kept");

    await writeFile(path, "old");

    await chmod(path, 0o640);

    await write(path, "new");

    expect(await modeOf(path)).toBe(0o640);
  });

  it("throws the original error and cleans up", async () => {
    const blocker = join(state.dir, "file");

    await writeFile(blocker, "");

    await expect(write(join(blocker, "child"), "x")).rejects.toMatchObject({ code: "ENOTDIR" });
    expect(await readdir(state.dir)).toEqual(["file"]);
  });
});

describe("createFileAtomic", () => {
  it("creates a missing file and leaves an existing one alone", async () => {
    const path = join(state.dir, "token");

    expect(await createFileAtomic(path, "first", { mode: 0o600 })).toBe(true);
    expect(await createFileAtomic(path, "second")).toBe(false);
    expect(await readFile(path, "utf8")).toBe("first");
    expect(await modeOf(path)).toBe(0o600);
    expect(await readdir(state.dir)).toEqual(["token"]);
  });
});
