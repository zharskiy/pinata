import { describe, expect, it } from "vitest";
import { mergeChanges, withoutFields } from "../../../core/agent-setup/write.ts";

describe("agent setup write", () => {
  it("merges changes field by field into existing agent entries", () => {
    expect(
      mergeChanges({ other: true, agents: { scout: { model: "fake/model", thinking: "low" } } }, [
        { name: "scout", patch: { thinking: "high" } },
      ]),
    ).toEqual({ other: true, agents: { scout: { model: "fake/model", thinking: "high" } } });
  });

  it("refuses an agents key that is not an object", () => {
    const change = { name: "scout", patch: { thinking: "high" } };

    expect(() => mergeChanges({ agents: [] }, [change])).toThrow('"agents" is not an object');
  });
});

describe("withoutFields", () => {
  it.each([
    {
      title: "removes the fields and keeps the rest",
      current: { other: 1, agents: { scout: { model: "fake/model", thinking: "low", skills: ["docs"] } } },
      expected: { other: 1, agents: { scout: { skills: ["docs"] } } },
    },
    {
      title: "drops an entry the removal leaves empty",
      current: { agents: { scout: { model: "fake/model" }, planner: { skills: [] } } },
      expected: { agents: { planner: { skills: [] } } },
    },
    {
      title: "leaves a non-object agent entry alone",
      current: { agents: { scout: "fast", planner: { thinking: "low" } } },
      expected: { agents: { scout: "fast" } },
    },
    {
      title: "changes nothing when no entry holds the fields",
      current: { agents: { planner: { skills: ["docs"] } } },
      expected: undefined,
    },
    { title: "changes nothing without an agents key", current: { maxConcurrent: 2 }, expected: undefined },
  ])("$title", ({ current, expected }) => {
    expect(withoutFields(current, ["model", "thinking"])).toEqual(expected);
  });

  it("refuses an agents key that is not an object", () => {
    expect(() => withoutFields({ agents: [] }, ["skills"])).toThrow('"agents" is not an object');
  });
});
