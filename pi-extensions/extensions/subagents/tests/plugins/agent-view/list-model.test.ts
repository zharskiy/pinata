import { describe, expect, it } from "vitest";
import { listSections, MAX_CLOSED_ROOTS, visibleRecords } from "../../../core/agent-view/list-model.ts";
import type { AgentRecord } from "../../../core/model/agent-record.ts";
import { agentRecord } from "../../support/agent-records.ts";

const NOW = 1_000_000;

const done = (id: string, endedAt: number, patch: Partial<AgentRecord> = {}) =>
  agentRecord({ id, state: "done", endedAt, ...patch });

const visible = (records: AgentRecord[]) => visibleRecords(records, new Set());

const sectionRows = (records: AgentRecord[]) =>
  listSections(records).map((section) => ({
    title: section.title,
    rows: section.rows.map((row) => `${row.depth}:${row.record.id}`),
  }));

describe("list model", () => {
  it("splits Running and Finished by the state of the root", () => {
    const records = [
      agentRecord({ id: "a", createdAt: 1 }),
      agentRecord({ id: "a1", callerId: "a", createdAt: 2 }),
      done("a2", NOW - 1_000, { callerId: "a", createdAt: 3 }),
      done("r", NOW - 1_000, { createdAt: 4 }),
      agentRecord({ id: "r1", callerId: "r", createdAt: 5 }),
    ];

    expect(sectionRows(visible(records))).toEqual([
      { title: "Running", rows: ["0:a", "1:a1", "1:a2", "0:r1"] },
      { title: "Finished (1)", rows: ["0:r"] },
    ]);
  });

  it("hides cleared closed rows", () => {
    const records = [done("r", NOW - 10), done("r1", NOW - 20, { callerId: "r" }), done("s", NOW - 5)];

    expect(visibleRecords(records, new Set(["r", "r1"])).map((record) => record.id)).toEqual(["s"]);
  });

  it("caps Completed roots, dropping the oldest with their subtrees and chains", () => {
    const roots = Array.from({ length: MAX_CLOSED_ROOTS }, (_, index) => done(`k${index}`, NOW - index));
    const old = [
      done("old-1", 1, { successorId: "old-2", state: "handoff" }),
      done("old-2", 2, { predecessorId: "old-1", chainIndex: 2 }),
      done("old-child", 1, { callerId: "old-2" }),
      done("older", 0),
    ];
    const ids = visible([...old, ...roots, agentRecord({ id: "a" })]).map((record) => record.id);

    expect(ids).toHaveLength(MAX_CLOSED_ROOTS + 1);
    expect(ids).toContain("a");
    expect(ids).toContain(`k${MAX_CLOSED_ROOTS - 1}`);
    expect(ids.filter((id) => id.startsWith("old"))).toEqual([]);
  });
});
