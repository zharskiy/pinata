import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { egressAllowList, loadEffectiveConfig } from "../../config/index.ts";
import { launcherRoot } from "../../shared/index.ts";
import { createConfigFile } from "./fixtures.ts";

const loadWith = async (config?: unknown) => {
  const file = await createConfigFile();

  if (config !== undefined) {
    await file.write(config);
  }

  return loadEffectiveConfig({ env: file.env });
};

describe("loadEffectiveConfig", () => {
  it("returns the defaults when no config file exists", async () => {
    const { config } = await loadWith();

    expect(config).toEqual({
      image: {},
      credentials: { rules: [] },
      egress: { allow: [], privateHosts: [], hostMcp: [] },
      tls: { extraCa: [] },
      mounts: { volumes: [] },
      env: { set: {} },
      resources: { pids: 4096 },
      vm: {},
      writeBack: { enabled: true, add: {} },
      agentFiles: [],
      setup: [],
      services: [],
      update: {},
      daily: [],
    });
  });

  it("allows only pi.dev by default", async () => {
    const { config } = await loadWith();

    expect(config.egress.allow).toEqual([]);
    expect(egressAllowList(config.egress)).toEqual(["pi.dev"]);
  });

  it("puts egress.allow after pi.dev without duplicates", async () => {
    const { config } = await loadWith({ egress: { allow: ["pi.dev", "repo1.maven.org", "corp.test"] } });

    expect(egressAllowList(config.egress)).toEqual(["pi.dev", "repo1.maven.org", "corp.test"]);
  });

  it("names the key of an invalid config file and points at the file", async () => {
    const file = await createConfigFile();

    await file.write({ resources: { pids: "2" } });

    await expect(loadEffectiveConfig({ env: file.env })).rejects.toMatchObject({
      message: "config: resources.pids must be a number",
      hint: `fix ${file.userFile}`,
    });
    await expect(loadWith("{ not json")).rejects.toThrow("invalid JSON");
  });
});

describe("loadEffectiveConfig with the example config", () => {
  it("loads examples/config.json and keeps every key it sets", async () => {
    const example = JSON.parse(await readFile(join(launcherRoot(), "examples", "config.json"), "utf8")) as {
      egress: { allow: string[]; privateHosts: string[] };
      credentials: { rules: unknown[] };
    };
    const { config } = await loadWith(example);

    expect(config.egress).toEqual({ ...example.egress, hostMcp: [] });
    expect(config.credentials.rules).toEqual(example.credentials.rules);
    expect(config.tls.extraCa).toEqual([
      { sha256: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef" },
    ]);
  });
});
