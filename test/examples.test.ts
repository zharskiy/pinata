import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");
const COMPANY = join(ROOT, "examples", "company");
const MERGE = join(COMPANY, "lib", "merge-config.mjs");

const filesUnder = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesUnder(join(dir, entry.name)) : [join(dir, entry.name)],
  );

const scripts = (extension: string) =>
  filesUnder(COMPANY)
    .filter((file) => file.endsWith(extension))
    .map((file) => relative(COMPANY, file));

const folders: string[] = [];

const scratch = () => {
  const folder = mkdtempSync(join(tmpdir(), "pinata-example-"));
  folders.push(folder);

  return folder;
};

const writeJson = (path: string, value: unknown) => writeFileSync(path, JSON.stringify(value));

const readJson = (path: string) => JSON.parse(readFileSync(path, "utf8"));

afterEach(() => {
  folders.splice(0).forEach((folder) => {
    rmSync(folder, { recursive: true, force: true });
  });
});

describe("examples/company", () => {
  it.each(scripts(".sh"))("%s is valid bash", (script) => {
    expect(() => execFileSync("bash", ["-n", join(COMPANY, script)], { stdio: "pipe" })).not.toThrow();
  });

  it.each(scripts(".mjs"))("%s is valid node", (script) => {
    expect(() =>
      execFileSync(process.execPath, ["--check", join(COMPANY, script)], { stdio: "pipe" }),
    ).not.toThrow();
  });

  it("merges the config and the pi settings", () => {
    const dir = scratch();
    const config = join(dir, "config.json");
    const fragment = join(dir, "fragment.json");
    const removed = join(dir, "removed.json");
    const settings = join(dir, "settings.json");
    const defaults = join(dir, "defaults.json");
    const apply = () =>
      execFileSync(process.execPath, [MERGE, "apply", config, fragment, removed, "/repo", "/node"], {
        stdio: "pipe",
      });
    const setDefaults = () =>
      execFileSync(process.execPath, [MERGE, "defaults", settings, defaults], { stdio: "pipe" });

    writeJson(config, { keep: 1, gone: { inner: true, other: 2 }, nested: { a: 1 }, list: [1, 2] });
    writeJson(fragment, { nested: { b: 2 }, list: [2, 3], run: ["{{node}}", "{{repo}}/x.mjs"] });
    writeJson(removed, ["gone.inner"]);
    writeJson(settings, { theme: "mine" });
    writeJson(defaults, { theme: "company", quietStartup: true });

    apply();

    const merged = {
      keep: 1,
      gone: { other: 2 },
      nested: { a: 1, b: 2 },
      list: [1, 2, 3],
      run: ["/node", "/repo/x.mjs"],
    };

    expect(readJson(config)).toEqual(merged);

    apply();

    expect(readJson(config)).toEqual(merged);
    expect(existsSync(`${config}.${process.pid}.tmp`)).toBe(false);

    setDefaults();

    expect(readJson(settings)).toEqual({ theme: "mine", quietStartup: true });
  });

  it("checks a config the merge leaves unchanged", () => {
    const dir = scratch();
    const config = join(dir, "config.json");
    const fragment = join(dir, "fragment.json");
    const removed = join(dir, "removed.json");
    const pinata = join(dir, "pinata");

    writeJson(config, { list: [1] });
    writeJson(fragment, { list: [1] });
    writeJson(removed, []);
    writeFileSync(pinata, "#!/bin/sh\necho refused >&2\nexit 1\n");
    chmodSync(pinata, 0o755);

    expect(() =>
      execFileSync(process.execPath, [MERGE, "apply", config, fragment, removed, "/repo", "/node", pinata], {
        stdio: "pipe",
      }),
    ).toThrow(/refused/);
    expect(readFileSync(config, "utf8")).toBe(JSON.stringify({ list: [1] }));
  });
});
