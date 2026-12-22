import { describe, expect, it } from "vitest";
import { carrySelection, treeOrder } from "../../core/components/tree.ts";
import { agentRecord } from "../support/agent-records.ts";

describe("tree order", () => {
  it("orders callers first, children under their caller and siblings by createdAt", () => {
    const rows = treeOrder([
      agentRecord({ id: "a", createdAt: 10 }),
      agentRecord({ id: "b", createdAt: 5 }),
      agentRecord({ id: "c", callerId: "a", createdAt: 7 }),
      agentRecord({ id: "d", callerId: "a", createdAt: 6 }),
    ]);

    expect(rows.map((row) => row.record.id)).toEqual(["b", "a", "d", "c"]);
    expect(rows.map((row) => row.depth)).toEqual([0, 0, 1, 1]);
    expect(rows.map((row) => row.first)).toEqual([true, false, true, false]);
  });

  it("renders a child whose caller is absent at depth 0", () => {
    const rows = treeOrder([agentRecord({ id: "c", callerId: "gone" })]);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ depth: 0, first: true });
  });

  it("collapses a chain to its terminal at the first link's position", () => {
    const rows = treeOrder([
      agentRecord({ id: "a", createdAt: 1, state: "handoff", successorId: "a2" }),
      agentRecord({ id: "b", createdAt: 2 }),
      agentRecord({ id: "a2", createdAt: 9, predecessorId: "a", chainIndex: 2 }),
    ]);

    expect(rows.map((row) => row.record.id)).toEqual(["a2", "b"]);
    expect(rows[0].depth).toBe(0);
  });
});

describe("selection", () => {
  it("carries the selection to the next row, else the previous, else none", () => {
    expect(carrySelection(["a", "b", "c"], ["a", "b", "c"], "b")).toBe("b");
    expect(carrySelection(["a", "b", "c"], ["a", "c"], "b")).toBe("c");
    expect(carrySelection(["a", "b", "c"], ["a"], "c")).toBe("a");
    expect(carrySelection(["a"], [], "a")).toBeUndefined();
    expect(carrySelection([], ["a"], undefined)).toBeUndefined();
  });
});
