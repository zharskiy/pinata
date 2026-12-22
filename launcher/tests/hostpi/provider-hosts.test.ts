import { readdir, readFile, utimes } from "node:fs/promises";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { type HostPi, readProviderHosts } from "../../hostpi/index.ts";
import { createProcessRunner, launcherRoot, stateLayout } from "../../shared/index.ts";
import { createScriptedRunner } from "../support/fake-runner.ts";
import { tempDir, writeText } from "./fixtures.ts";

const SAMPLE = join(import.meta.dirname, "provider-hosts-sample.json");

const PI: HostPi = {
  command: [process.execPath, "/opt/pi/cli.js"],
  hostJob: ["/opt/agent/bin/pi"],
  version: "1.5.0",
  packageDir: "/opt/pi",
  location: "/opt/agent/bin/pi",
};

const SCRIPT = join(launcherRoot(), "hostpi", "provider-hosts.mjs");

const sampleRunner = async () => {
  const stdout = await readFile(SAMPLE, "utf8");

  return createScriptedRunner([{ argv: [process.execPath, SCRIPT, PI.packageDir], result: { stdout } }]);
};

describe("readProviderHosts", () => {
  it("runs the bundled script, returns its table and caches it per pi version", async () => {
    const stateDir = tempDir("provider-hosts");
    const fake = await sampleRunner();
    const first = await readProviderHosts({ stateDir, runner: fake.runner, pi: PI });
    const second = await readProviderHosts({
      stateDir,
      runner: fake.runner,
      pi: PI,
    });
    const cached = JSON.parse(await readFile(stateLayout(stateDir).providerHosts("1.5.0"), "utf8"));

    expect(first.notices).toEqual([]);
    expect(first.hosts).toEqual(JSON.parse(await readFile(SAMPLE, "utf8")));
    expect(second.hosts).toEqual(first.hosts);
    expect(cached).toEqual(first.hosts);
    expect(fake.calls).toHaveLength(1);
  });

  it("drops the table of another pi version over four weeks old when it caches a new one, and keeps a recent one", async () => {
    const stateDir = tempDir("provider-hosts");
    const fake = await sampleRunner();
    const layout = stateLayout(stateDir);
    const old = new Date(Date.now() - 5 * 7 * 24 * 60 * 60 * 1000);

    await writeText(layout.providerHosts("1.3.0"), "{}");

    await writeText(layout.providerHosts("1.4.0"), "{}");

    await utimes(layout.providerHosts("1.3.0"), old, old);

    await readProviderHosts({ stateDir, runner: fake.runner, pi: PI });

    expect((await readdir(layout.providerHostsDir)).sort()).toEqual(["v2-1.4.0.json", "v2-1.5.0.json"]);
  });

  it("returns an empty table with a notice when the script fails or prints something else", async () => {
    const stateDir = tempDir("provider-hosts");
    const failing = createScriptedRunner([
      { argv: [process.execPath], result: { code: 1, stderr: "boom\n" } },
    ]);
    const garbled = createScriptedRunner([
      { argv: [process.execPath], result: { stdout: '{"x":{"hosts":"no"}}' } },
    ]);
    const failed = await readProviderHosts({
      stateDir,
      runner: failing.runner,
      pi: PI,
    });
    const unreadable = await readProviderHosts({
      stateDir,
      runner: garbled.runner,
      pi: PI,
    });

    expect(failed).toEqual({ hosts: {}, notices: [expect.stringContaining("boom")] });
    expect(unreadable.hosts).toEqual({});
    expect(unreadable.notices).toHaveLength(1);
  });

  it("ignores a broken cache file and runs the script again", async () => {
    const stateDir = tempDir("provider-hosts");
    const fake = await sampleRunner();

    await writeText(stateLayout(stateDir).providerHosts("1.5.0"), "not json");

    const result = await readProviderHosts({
      stateDir,
      runner: fake.runner,
      pi: PI,
    });

    expect(Object.keys(result.hosts)).toHaveLength(3);
    expect(fake.calls).toHaveLength(1);
  });
});

describe("provider-hosts.mjs", () => {
  it("prints a table of host lists and API key variables from the installed pi, whatever the environment", async () => {
    const piDir = resolve(launcherRoot(), "..", "node_modules", "@earendil-works", "pi-coding-agent");
    const result = await createProcessRunner().run(process.execPath, [SCRIPT, piDir]);
    const table = JSON.parse(result.stdout) as Record<string, { hosts: unknown; envVars?: unknown }>;
    const entries = Object.values(table);

    expect(result.code).toBe(0);
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.some((entry) => Array.isArray(entry.envVars) && entry.envVars.length > 0)).toBe(true);
    entries.forEach((entry) => {
      expect(["hosts", "envVars"]).toEqual(expect.arrayContaining(Object.keys(entry)));
      (Array.isArray(entry.envVars) ? entry.envVars : []).forEach((name) => {
        expect(name).toMatch(/^[A-Z][A-Z0-9_]*$/);
      });
      expect(Array.isArray(entry.hosts)).toBe(true);
      (entry.hosts as unknown[]).forEach((host) => {
        expect(host).toMatch(/^[a-z0-9.-]+$/);
      });
    });
    expect(entries.some((entry) => (entry.hosts as unknown[]).length > 0)).toBe(true);
  });

  it("exits non-zero when no pi is found", async () => {
    const dir = tempDir("provider-hosts-empty");
    const result = await createProcessRunner().run(process.execPath, [SCRIPT, dir]);

    expect(result.code).toBe(1);
    expect(result.stdout).toBe("");
  });
});

const AI_PATH = join("node_modules", "@earendil-works", "pi-ai");

const PI_PATH = join("node_modules", "@earendil-works", "pi-coding-agent");

const NO_KEY = "async () => undefined";

const writeFakeAi = async (aiDir: string, host: string, resolve = NO_KEY) => {
  await writeText(
    join(aiDir, "package.json"),
    JSON.stringify({ exports: { "./providers/*": { import: "./dist/providers/*.js" } } }),
  );

  await writeText(
    join(aiDir, "dist", "providers", "all.js"),
    [
      'export const getBuiltinProviders = () => ["example"];',
      "export const getBuiltinModels = () => [];",
      `export const getAllBuiltinModels = () => [{ baseUrl: "https://${host}/v1" }];`,
      `export const builtinProviders = () => [{ id: "example", auth: { apiKey: { resolve: ${resolve} } } }];`,
    ].join("\n"),
  );
};

const tableFrom = async (piDir: string) => {
  const result = await createProcessRunner().run(process.execPath, [SCRIPT, piDir]);

  return result.code === 0 ? JSON.parse(result.stdout) : result.stderr;
};

describe("provider-hosts.mjs finds pi-ai in both install layouts", () => {
  it("takes pi-ai nested under the pi package, as an npm global install lays it out", async () => {
    const prefix = tempDir("provider-hosts-npm-global");
    const piDir = join(prefix, "lib", PI_PATH);

    await writeText(join(piDir, "package.json"), "{}");

    await writeFakeAi(join(piDir, AI_PATH), "nested.example.com");

    expect(await tableFrom(piDir)).toEqual({ example: { hosts: ["nested.example.com"] } });
  });

  it("takes pi-ai beside the pi package, as the managed install lays it out", async () => {
    const release = tempDir("provider-hosts-managed");
    const piDir = join(release, PI_PATH);

    await writeText(join(piDir, "package.json"), "{}");

    await writeFakeAi(join(release, AI_PATH), "sibling.example.com");

    expect(await tableFrom(piDir)).toEqual({ example: { hosts: ["sibling.example.com"] } });
  });

  it("prefers the nested pi-ai over a sibling one, as node resolves it", async () => {
    const prefix = tempDir("provider-hosts-both");
    const piDir = join(prefix, "lib", PI_PATH);

    await writeText(join(piDir, "package.json"), "{}");

    await writeFakeAi(join(piDir, AI_PATH), "nested.example.com");

    await writeFakeAi(join(prefix, "lib", AI_PATH), "sibling.example.com");

    expect(await tableFrom(piDir)).toEqual({ example: { hosts: ["nested.example.com"] } });
  });
});

describe("provider-hosts.mjs reads the variables of a provider", () => {
  it("keeps every variable sent as the key or a header, in order, and no other", async () => {
    const piDir = join(tempDir("provider-hosts-variables"), PI_PATH);
    const resolve = `async ({ ctx }) => {
      const baseUrl = await ctx.env("BASE_URL");
      const token = await ctx.env("AUTH_TOKEN");

      return token === undefined
        ? { auth: { baseUrl, apiKey: await ctx.env("API_KEY") } }
        : { auth: { baseUrl, headers: { Authorization: "Bearer " + token } } };
    }`;

    await writeText(join(piDir, "package.json"), "{}");

    await writeFakeAi(join(piDir, AI_PATH), "api.example.com", resolve);

    expect(await tableFrom(piDir)).toEqual({
      example: { hosts: ["api.example.com"], envVars: ["AUTH_TOKEN", "API_KEY"] },
    });
  });

  it("keeps the hosts of a provider whose key lookup throws", async () => {
    const piDir = join(tempDir("provider-hosts-throws"), PI_PATH);

    await writeText(join(piDir, "package.json"), "{}");

    await writeFakeAi(join(piDir, AI_PATH), "api.example.com", "async () => { throw new Error(); }");

    expect(await tableFrom(piDir)).toEqual({ example: { hosts: ["api.example.com"] } });
  });
});

describe("provider host lookups stay inside their install", () => {
  it("gives up with a notice when the script does not answer within 30 s", async () => {
    const stateDir = tempDir("provider-hosts");
    const fake = createScriptedRunner([{ argv: [process.execPath], result: { code: 124, timedOut: true } }]);
    const result = await readProviderHosts({ stateDir, runner: fake.runner, pi: PI });

    expect(result).toEqual({
      hosts: {},
      notices: [
        "provider host table unavailable (no answer within 30 s); built-in providers get no credential rules",
      ],
    });
    expect(fake.calls[0]?.options.timeoutMs).toBe(30_000);
  });

  it("does not take a pi-ai from above the pi install", async () => {
    const dir = tempDir("provider-hosts-above");

    await writeText(join(dir, "node_modules", "@earendil-works", "pi-ai", "package.json"), "{}");

    const result = await createProcessRunner().run(process.execPath, [SCRIPT, join(dir, "loose", "pi")]);

    expect(result.code).toBe(1);
    expect(result.stderr).toContain("not found");
  });

  it("looks up to the workspace root of a pi checkout without node_modules above it", async () => {
    const dir = tempDir("provider-hosts-workspace");

    await writeText(join(dir, "package.json"), JSON.stringify({ workspaces: ["packages/*"] }));

    await writeText(join(dir, "node_modules", "@earendil-works", "pi-ai", "package.json"), "{}");

    const result = await createProcessRunner().run(process.execPath, [
      SCRIPT,
      join(dir, "packages", "coding-agent"),
    ]);

    expect(result.code).toBe(1);
    expect(result.stderr).toContain("no ./providers/* export");
  });
});
