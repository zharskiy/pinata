import { describe, expect, it } from "vitest";
import { skillOfRead } from "../tools/skill-reads.ts";

const skill = (args: unknown, name = "read") => skillOfRead(name, args, "/repo", "/home/me");

describe("skillOfRead", () => {
  it("finds the skill in an absolute path", () => {
    expect(skill({ path: "/x/skills/tdd/SKILL.md" })).toEqual({ name: "tdd" });
  });

  it.each([
    ["another file", { path: "/x/tdd/mocking.md" }],
    ["null args", null],
  ])("finds nothing for %s", (_case, args) => {
    expect(skill(args)).toBeUndefined();
  });
});
