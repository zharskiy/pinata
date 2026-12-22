import { readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  LauncherError,
  parseJsonObject,
  readJsonFile,
  readJsonObject,
  readText,
  writeJsonFile,
} from "../../shared/index.ts";
import { tempDir as sharedTempDir } from "../support/temp-dir.ts";

const tempDir = () => sharedTempDir("json");

describe("readJsonFile", () => {
  it("returns undefined when the file is missing", async () => {
    expect(await readJsonFile(join(tempDir(), "missing.json"))).toBeUndefined();
  });

  it("parses the file", async () => {
    const path = join(tempDir(), "config.json");

    await writeFile(path, '{"backend":"colima"}');

    expect(await readJsonFile<{ backend: string }>(path)).toEqual({ backend: "colima" });
  });

  it("throws a LauncherError naming the file on invalid JSON", async () => {
    const path = join(tempDir(), "broken.json");

    await writeFile(path, "{");

    const result = readJsonFile(path);

    await expect(result).rejects.toBeInstanceOf(LauncherError);
    await expect(result).rejects.toThrow(`${path}: invalid JSON`);
  });
});

describe("readText", () => {
  it("returns the text, and undefined when the file is missing", async () => {
    const dir = tempDir();
    const path = join(dir, "config.json");

    await writeFile(path, "{ broken");

    expect(await readText(path)).toBe("{ broken");
    expect(await readText(join(dir, "missing.json"))).toBeUndefined();
  });

  it("throws a LauncherError naming the path when it cannot be read", async () => {
    const dir = tempDir();
    const result = readText(dir);

    await expect(result).rejects.toBeInstanceOf(LauncherError);
    await expect(result).rejects.toThrow(`${dir}: `);
  });
});

describe("writeJsonFile", () => {
  it("creates missing folders and writes formatted JSON with a trailing newline", async () => {
    const path = join(tempDir(), "nested", "deeper", "state.json");

    await writeJsonFile(path, { ports: [3000] });

    expect(await readFile(path, "utf8")).toBe('{\n  "ports": [\n    3000\n  ]\n}\n');
  });

  it("applies the requested file mode", async () => {
    const path = join(tempDir(), "secret.json");

    await writeJsonFile(path, {}, { mode: 0o600 });

    expect((await stat(path)).mode & 0o777).toBe(0o600);
  });
});

describe("lenient JSON objects", () => {
  it("parses an object and answers undefined for anything else", () => {
    expect(parseJsonObject('{"a":1}')).toEqual({ a: 1 });
    expect(parseJsonObject("[1]")).toBeUndefined();
    expect(parseJsonObject("{ not json")).toBeUndefined();
  });

  it("reads an object file and answers undefined when it is missing, invalid or not an object", async () => {
    const dir = tempDir();

    await writeFile(join(dir, "good.json"), '{"a":1}');

    await writeFile(join(dir, "bad.json"), "{ not json");

    await writeFile(join(dir, "list.json"), "[1]");

    expect(await readJsonObject(join(dir, "good.json"))).toEqual({ a: 1 });
    expect(await readJsonObject(join(dir, "bad.json"))).toBeUndefined();
    expect(await readJsonObject(join(dir, "list.json"))).toBeUndefined();
    expect(await readJsonObject(join(dir, "missing.json"))).toBeUndefined();
    expect(await readJsonObject(dir)).toBeUndefined();
  });
});
