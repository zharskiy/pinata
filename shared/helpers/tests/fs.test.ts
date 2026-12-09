import { mkdir, mkdtemp, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  fileSizeOrZero,
  isDirectory,
  isDirectorySync,
  PRIVATE_DIR_MODE,
  PRIVATE_FILE_MODE,
  readTextIfExists,
  readTextOrUndefined,
} from "../index.ts";

const state = { dir: "" };
const created: string[] = [];

beforeEach(async () => {
  state.dir = await mkdtemp(join(tmpdir(), "pi-test-helpers-fs-"));
  created.push(state.dir);
});

afterEach(async () => {
  await Promise.all(created.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("readTextOrUndefined", () => {
  it("reads a file and gives undefined when it cannot be read for any reason", async () => {
    const file = join(state.dir, "a.txt");

    await writeFile(file, "é");

    expect(await readTextOrUndefined(file)).toBe("é");
    expect(await readTextOrUndefined(join(state.dir, "missing"))).toBeUndefined();
    expect(await readTextOrUndefined(state.dir)).toBeUndefined();
  });
});

describe("readTextIfExists", () => {
  it("gives undefined only for a missing file and throws any other failure", async () => {
    const file = join(state.dir, "a.txt");

    await writeFile(file, "text");

    expect(await readTextIfExists(file)).toBe("text");
    expect(await readTextIfExists(join(state.dir, "missing"))).toBeUndefined();
    await expect(readTextIfExists(state.dir)).rejects.toMatchObject({ code: "EISDIR" });
  });
});

describe("fileSizeOrZero", () => {
  it("gives the size of a file and 0 when it cannot be read", async () => {
    const file = join(state.dir, "a.txt");

    await writeFile(file, "four");

    expect(fileSizeOrZero(file)).toBe(4);
    expect(fileSizeOrZero(join(state.dir, "missing"))).toBe(0);
  });
});

describe("isDirectory", () => {
  it("is true only for a directory, through a link too, and false for a file or a missing path", async () => {
    const file = join(state.dir, "a.txt");
    const link = join(state.dir, "link");

    await writeFile(file, "text");

    await symlink(state.dir, link);

    expect([await isDirectory(state.dir), await isDirectory(link), await isDirectory(file)]).toEqual([
      true,
      true,
      false,
    ]);
    expect(await isDirectory(join(state.dir, "missing"))).toBe(false);
    expect([isDirectorySync(state.dir), isDirectorySync(link), isDirectorySync(file)]).toEqual([
      true,
      true,
      false,
    ]);
    expect(isDirectorySync(join(state.dir, "missing"))).toBe(false);
  });
});

describe("private modes", () => {
  it("leave a file readable and a folder enterable by its owner alone", async () => {
    const file = join(state.dir, "secret");
    const folder = join(state.dir, "private");

    await writeFile(file, "x", { mode: PRIVATE_FILE_MODE });

    await mkdir(folder, { mode: PRIVATE_DIR_MODE });

    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect((await stat(folder)).mode & 0o777).toBe(0o700);
  });
});
