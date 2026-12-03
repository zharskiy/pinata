import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  loadEffectiveConfig,
  validateConfig,
  withinCeiling,
  writeBackFileProblem,
} from "../../config/index.ts";
import { launcherPaths } from "../../shared/index.ts";

const homes: string[] = [];

const tempHome = async () => {
  const home = await mkdtemp(join(tmpdir(), "pinata-host-mcp-"));

  homes.push(home);

  return home;
};

const writeJson = async (path: string, value: unknown) => {
  await mkdir(dirname(path), { recursive: true });

  await writeFile(path, JSON.stringify(value));
};

afterEach(async () => {
  await Promise.all(homes.splice(0).map((home) => rm(home, { recursive: true, force: true })));
});

describe("egress.hostMcp in the config", () => {
  it("accepts MCP server names", () => {
    expect(validateConfig({ egress: { hostMcp: ["jetbrains", "My_IDE-2"] } })).toEqual({
      egress: { hostMcp: ["jetbrains", "My_IDE-2"] },
    });
  });

  it.each(["ide.example.com", "a/b", "", "x".repeat(64)])("refuses %j", (name) => {
    expect(() => validateConfig({ egress: { hostMcp: [name] } })).toThrow(
      "is not an MCP server name (letters, digits, _ and -, at most 63)",
    );
  });

  it("defaults to no routes", async () => {
    const home = await tempHome();

    expect((await loadEffectiveConfig({ home, env: {} })).config.egress.hostMcp).toEqual([]);
  });
});

describe("who can set egress.hostMcp and the routes", () => {
  it("reads egress.hostMcp only from the user config, never from a project file", async () => {
    const home = await tempHome();
    const project = join(home, "work", "repo");

    await writeJson(join(project, ".pi", "pinata", "config.json"), { egress: { hostMcp: ["project"] } });

    await writeJson(join(project, ".pi", "pinata.json"), { egress: { hostMcp: ["project"] } });

    await writeJson(join(project, "pinata.json"), { egress: { hostMcp: ["project"] } });

    expect((await loadEffectiveConfig({ home, env: {} })).config.egress.hostMcp).toEqual([]);

    await writeJson(launcherPaths({ home, env: {} }).userConfigFile, { egress: { hostMcp: ["user"] } });

    expect((await loadEffectiveConfig({ home, env: {} })).config.egress.hostMcp).toEqual(["user"]);
  });

  it("never writes mcp.json or pinata's config back from the sandbox", () => {
    expect(writeBackFileProblem("mcp.json")).toBe("is never written back to the host");
    expect(writeBackFileProblem("config.json")).toBeDefined();
    expect(withinCeiling({ "mcp.json": { mcpServers: { type: "json" } }, "config.json": {} })).toEqual({});
  });
});
