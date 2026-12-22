import { lstatSync, readFileSync, readlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { useTempDirs } from "../index.ts";
import { isolateAgentDir, prepareAgentDir, restoreAgentDir } from "../pi/live/index.ts";

const tempDirs = useTempDirs();

const tempDir = () => tempDirs.make("pi-live-agent-dir-");

describe("prepareAgentDir", () => {
  it("links auth.json to the real file and copies models.json", () => {
    const real = tempDir();
    const temp = tempDir();

    writeFileSync(join(real, "auth.json"), '{"a":1}');
    writeFileSync(join(real, "models.json"), '{"m":1}');
    writeFileSync(join(real, "AGENTS.md"), "context");

    prepareAgentDir(real, temp);

    expect(lstatSync(join(temp, "auth.json")).isSymbolicLink()).toBe(true);
    expect(readlinkSync(join(temp, "auth.json"))).toBe(join(real, "auth.json"));
    expect(lstatSync(join(temp, "models.json")).isSymbolicLink()).toBe(false);
    expect(readFileSync(join(temp, "models.json"), "utf8")).toBe('{"m":1}');
    expect(() => lstatSync(join(temp, "AGENTS.md"))).toThrow();
  });
});

describe("isolateAgentDir", () => {
  it("points PI_CODING_AGENT_DIR at the temp dir, leaves the real auth file alone and restores the variable", () => {
    const real = tempDir();
    const agentDir = tempDir();
    const before = process.env.PI_CODING_AGENT_DIR;

    writeFileSync(join(real, "auth.json"), '{"a":1}');

    isolateAgentDir(real, agentDir);

    expect(process.env.PI_CODING_AGENT_DIR).toBe(agentDir);
    expect(lstatSync(join(agentDir, "auth.json")).isSymbolicLink()).toBe(true);

    restoreAgentDir();

    expect(process.env.PI_CODING_AGENT_DIR).toBe(before);
    expect(readFileSync(join(real, "auth.json"), "utf8")).toBe('{"a":1}');
  });
});
