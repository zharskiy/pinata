import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readHostPiFiles } from "../../hostpi/index.ts";
import { tempDir, writeJson, writeText } from "./fixtures.ts";

describe("readHostPiFiles", () => {
  it("reads the four pi files and leaves absent ones undefined", async () => {
    const agentDir = tempDir("host-files");

    await writeJson(join(agentDir, "auth.json"), { a: { type: "api_key", key: "k" } });

    await writeJson(join(agentDir, "settings.json"), { packages: [] });

    const files = await readHostPiFiles(agentDir);

    expect(files).toEqual({
      agentDir,
      auth: { a: { type: "api_key", key: "k" } },
      models: undefined,
      mcp: undefined,
      settings: { packages: [] },
      notices: [],
    });
  });

  it("reads a BOM in any file, and comments and trailing commas in models.json, as pi does", async () => {
    const agentDir = tempDir("host-files");

    await writeText(join(agentDir, "auth.json"), '\uFEFF{ "a": {} }');

    await writeText(
      join(agentDir, "models.json"),
      '\uFEFF{\n  // "old": 1,\n  "url": "https://a.example/,}", // note\n  "list": [1, 2, ],\n}',
    );

    const files = await readHostPiFiles(agentDir);

    expect(files.auth).toEqual({ a: {} });
    expect(files.models).toEqual({ url: "https://a.example/,}", list: [1, 2] });
    expect(files.notices).toEqual([]);
  });

  it("turns invalid JSON into a notice that carries no file content", async () => {
    const agentDir = tempDir("host-files");

    await writeText(join(agentDir, "auth.json"), '{ "a": {}, } // note');

    await writeText(join(agentDir, "models.json"), '{ "apiKey": "SECRET-IN-BROKEN-FILE"');

    await writeJson(join(agentDir, "mcp.json"), ["not", "an", "object"]);

    const files = await readHostPiFiles(agentDir);

    expect(files.auth).toBeUndefined();
    expect(files.models).toBeUndefined();
    expect(files.mcp).toBeUndefined();
    expect(files.notices).toEqual([
      `${join(agentDir, "auth.json")}: invalid JSON object, ignored`,
      `${join(agentDir, "models.json")}: invalid JSON object, ignored`,
      `${join(agentDir, "mcp.json")}: invalid JSON object, ignored`,
    ]);
    expect(JSON.stringify(files)).not.toContain("SECRET-IN-BROKEN-FILE");
  });
});
