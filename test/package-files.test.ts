import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..");
const AGENTS = "pi-extensions/extensions/subagents/agents/";

const packed = (): string[] => {
  const output = execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });

  return (JSON.parse(output) as Array<{ files: Array<{ path: string }> }>)[0].files.map((file) => file.path);
};

const frontmatterLine = (path: string, key: string) =>
  readFileSync(join(ROOT, path), "utf8")
    .match(new RegExp(`^${key}:(.*)$`, "m"))?.[1]
    .trim() ?? "";

const listedSkills = (path: string) =>
  (frontmatterLine(path, "skills").match(/^\[(.*)\]$/)?.[1] ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter((name) => name !== "");

describe("the published package", () => {
  const files = packed();

  it("ships every skill the shipped agent files name", () => {
    const shippedSkills = files
      .filter((path) => path.endsWith("/SKILL.md"))
      .map((path) => frontmatterLine(path, "name"));
    const agentSkills = files
      .filter((path) => path.startsWith(AGENTS) && path.endsWith(".md"))
      .flatMap((path) => listedSkills(path));

    expect(agentSkills).not.toEqual([]);
    expect(agentSkills.filter((name) => !shippedSkills.includes(name))).toEqual([]);
  });

  it("ships no test files", () => {
    const testFiles = files.filter(
      (path) =>
        /\.(test|eval)\.[cm]?[jt]s$/.test(path) ||
        (/(^|\/)tests\//.test(path) && !path.startsWith("pi-extensions/skills/")),
    );

    expect(testFiles).toEqual([]);
  });
});
