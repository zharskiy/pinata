import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadDefinitions } from "../../core/agent-definitions/loader.ts";
import { type AgentRecord, chainLinks, chainTerminal, isLead } from "../../core/model/agent-record.ts";
import { agentDefinition, agentRecord } from "../support/agent-records.ts";
import { tempDir } from "../support/subagents-harness.ts";

describe("isLead", () => {
  it("is true for an agent that may start subagents", () => {
    expect(isLead(agentDefinition({ name: "reviewer", subagents: ["scout", "shell"] }))).toBe(true);
    expect(isLead(agentDefinition({ name: "boss", subagents: "all" }))).toBe(true);
    expect(isLead(agentDefinition({ name: "scout", subagents: [] }))).toBe(false);
  });

  it("ignores the folder the agent file sits in", () => {
    const dir = tempDir();
    const file = (name: string, subagents: string) =>
      `---\nname: ${name}\ndescription: d\nlimit: 50000\ntools: []\nskills: []\nsubagents: ${subagents}\n---\n`;

    mkdirSync(join(dir, "chores"), { recursive: true });
    writeFileSync(join(dir, "chores", "mine.md"), file("mine", "[helper]"));
    writeFileSync(join(dir, "helper.md"), file("helper", "[]"));

    const loaded = loadDefinitions([{ path: dir, source: "project" }]).definitions;

    expect([loaded.get("mine"), loaded.get("helper")].map((entry) => entry && isLead(entry))).toEqual([
      true,
      false,
    ]);
  });
});

const indexOf = (records: AgentRecord[]) => new Map(records.map((record) => [record.id, record]));

const ids = (records: AgentRecord[]) => records.map((record) => record.id);

describe("chain walks", () => {
  it("stops at a predecessor cycle", () => {
    const records = indexOf([
      agentRecord({ id: "a", predecessorId: "c" }),
      agentRecord({ id: "b", predecessorId: "a" }),
      agentRecord({ id: "c", predecessorId: "b" }),
    ]);

    expect(ids(chainLinks(records, records.get("c") as AgentRecord))).toEqual(["a", "b", "c"]);
  });

  it("stops at a successor cycle", () => {
    const records = indexOf([
      agentRecord({ id: "a", successorId: "b" }),
      agentRecord({ id: "b", successorId: "c" }),
      agentRecord({ id: "c", successorId: "a" }),
    ]);

    expect(chainTerminal(records, records.get("a") as AgentRecord).id).toBe("c");
  });
});
