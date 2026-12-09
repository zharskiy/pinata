import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { useTempDirs } from "../pi-extensions/test/framework/index.ts";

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

const temp = useTempDirs();

const scratch = () => temp.make("pinata-example-");

const writeJson = (path: string, value: unknown) => writeFileSync(path, JSON.stringify(value));

const readJson = (path: string) => JSON.parse(readFileSync(path, "utf8"));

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

    writeJson(config, {
      keep: 1,
      gone: { inner: true, other: 2 },
      nested: { a: 1 },
      list: [1, 2],
      add: { "pi-x.json": { k: { type: "enum", values: [1] }, old: { type: "json" } } },
    });
    writeJson(fragment, {
      nested: { b: 2 },
      list: [2, 3],
      run: ["{{node}}", "{{repo}}/x.mjs"],
      add: { "pi-x.json": { k: { type: "json" } } },
    });
    writeJson(removed, ["gone.inner", ["add", "pi-x.json", "old"]]);
    writeJson(settings, { theme: "mine" });
    writeJson(defaults, { theme: "company", quietStartup: true });

    apply();

    const merged = {
      keep: 1,
      gone: { other: 2 },
      nested: { a: 1, b: 2 },
      list: [1, 2, 3],
      run: ["/node", "/repo/x.mjs"],
      add: { "pi-x.json": { k: { type: "json" } } },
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

  it.each([
    ["goes on when the extensions are already gone", "No matching package found for npm:@zharskiy/pinata", 0],
    ["stops on any other failure of pi remove", "EACCES: permission denied", 1],
  ])("uninstall %s", (_case, message, status) => {
    const home = scratch();
    const stubs = join(home, "stubs");
    const stub = (path: string, body: string) => {
      writeFileSync(path, `#!/bin/sh\n${body}\n`);
      chmodSync(path, 0o755);
    };

    [stubs, join(home, "bin")].forEach((dir) => {
      mkdirSync(dir);
    });
    stub(join(stubs, "npm"), `echo "${home}"`);
    stub(join(home, "bin", "pi"), `echo "${message}"\nexit 1`);

    const run = spawnSync("bash", [join(COMPANY, "uninstall.sh")], {
      encoding: "utf8",
      env: { HOME: home, PATH: `${stubs}:/usr/bin:/bin`, PI_CODING_AGENT_DIR: join(home, "agent") },
    });

    expect(run.status).toBe(status);
    expect(run.stdout.includes("pi stays")).toBe(status === 0);
  });

  it("reports the extensions pi has installed against the manifest", () => {
    const dir = scratch();
    const upstream = join(dir, "upstream");
    const clone = join(dir, "clone");
    const agentDir = join(dir, "agent");
    const manifest = readJson(join(COMPANY, "versions.json"));
    const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, stdio: "pipe" });
    const check = (extensions: string) => {
      writeJson(join(agentDir, "settings.json"), {
        packages: ["npm:other@1.0.0", { source: `npm:@zharskiy/pinata@${extensions}` }],
      });

      return JSON.parse(
        execFileSync(process.execPath, [join(clone, "check-update.mjs")], {
          encoding: "utf8",
          env: {
            ...process.env,
            PINATA_VERSION: manifest.pinata,
            PINATA_PI_VERSION: manifest.pi,
            PI_CODING_AGENT_DIR: agentDir,
          },
        }),
      );
    };

    mkdirSync(upstream);

    mkdirSync(agentDir);

    ["check-update.mjs", "versions.json", "CHANGELOG.md"].forEach((file) => {
      cpSync(join(COMPANY, file), join(upstream, file));
    });

    git(upstream, "init", "-q");

    git(upstream, "add", ".");

    git(upstream, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "kit");

    git(dir, "clone", "-q", upstream, clone);

    expect(check(manifest.extensions)).toMatchObject({ status: "current" });
    expect(check("0.0.1")).toMatchObject({
      status: "available",
      message: expect.stringContaining(`- extensions 0.0.1 → ${manifest.extensions}`),
    });
  });
});
