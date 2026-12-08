import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SHIPPED = [
  "examples",
  "launcher",
  "pi-extensions/extensions",
  "pi-extensions/platform",
  "pi-extensions/skills",
  "shared",
];
const DATED_DOCS = ["MIGRATION.md"];
const DATED = /@deprecated Remove after (\d{4}-\d{2}-\d{2}): \S/;
const FORM = "@deprecated Remove after YYYY-MM-DD: <what to delete>";

const problemOf = (line: string, today: string) => {
  const date = DATED.exec(line)?.[1];

  if (!date) {
    return `${line}\n  write the marker as "${FORM}"`;
  }

  return date < today ? `${line}\n  removal date ${date} has passed; delete the code it marks` : undefined;
};

const problemsIn = (lines: readonly string[], today: string) =>
  lines.map((line) => problemOf(line, today)).filter((problem) => problem !== undefined);

const markers = (pathspecs: readonly string[]) => {
  const grep = spawnSync("git", ["grep", "--untracked", "-n", "@deprecated", "--", ...pathspecs], {
    cwd: join(import.meta.dirname, ".."),
    encoding: "utf8",
  });

  expect([0, 1], grep.stderr).toContain(grep.status);

  return grep.stdout.split("\n").filter(Boolean);
};

describe("deprecations", () => {
  it("every deprecation marker in shipped source and dated docs carries a removal date that has not passed", () => {
    const lines = [...markers([...SHIPPED, ":(exclude)*.md"]), ...markers(DATED_DOCS)];
    const today = new Date().toISOString().slice(0, 10);

    expect(problemsIn(lines, today)).toEqual([]);
  });

  it("flags a passed, missing or malformed removal date", () => {
    const lines = [
      "a.ts:1:/** @deprecated Remove after 2027-01-05: the old reader. */",
      "a.ts:2:/** @deprecated Remove after 2027-01-04: the old reader. */",
      "a.ts:3:/** @deprecated the old reader. */",
      "a.ts:4:/** @deprecated Remove after 2027-01-05 */",
    ];

    expect(problemsIn(lines, "2027-01-05")).toEqual([
      `${lines[1]}\n  removal date 2027-01-04 has passed; delete the code it marks`,
      `${lines[2]}\n  write the marker as "${FORM}"`,
      `${lines[3]}\n  write the marker as "${FORM}"`,
    ]);
  });
});
