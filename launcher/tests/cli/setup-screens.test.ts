import { describe, expect, it } from "vitest";
import { applyLines, automaticLabel, vmCollapsed } from "../../cli/setup/screens.ts";
import type { Plan } from "../../cli/setup/types.ts";
import { factsOf, runningVm } from "./setup-fixtures.ts";

const FACTS = factsOf();

const planOf = (overrides: Partial<Plan>): Plan => ({
  next: {},
  text: "{}\n",
  changes: [],
  reindented: false,
  vm: { kind: "none" },
  problems: [],
  ...overrides,
});

const SHAPE = { existed: true, indent: "  " };

describe("the hub", () => {
  it("lists each change with its old and new value, and says the file gets reindented", () => {
    const plan = planOf({
      changes: [
        {
          key: "image.packages",
          kind: "change",
          before: ["ripgrep", "imagemagick"],
          after: ["ripgrep", "imagemagick", "postgresql-client"],
        },
        { key: "vm.cpus", kind: "remove", before: 6 },
      ],
      reindented: true,
    });

    expect(applyLines(plan, FACTS, SHAPE, 76, false)).toEqual([
      "When you apply:",
      "  • change ~/.pi/agent/pinata/config.json",
      '      ~ image.packages   ["ripgrep","imagemagick"]',
      '                         → ["ripgrep","imagemagick","postgresql-client"]',
      "      - vm.cpus          6   (back to automatic: 8)",
      "      (the rest of the file is kept; its indentation is normalised to 2",
      "      spaces)",
    ]);
  });
});

describe("the VM size editor", () => {
  it("shows the size a smaller VM keeps under automatic, not this Mac's automatic size", () => {
    const small = { ...FACTS, vm: runningVm({ cpus: 2, memoryGiB: 4, diskGiB: 60 }) };

    expect(automaticLabel(small)).toBe("2 CPUs · 4 GiB memory · 60 GiB disk");
    expect(vmCollapsed("automatic", small, false)).toBe("Automatic: 2 CPUs · 4 GiB memory · 60 GiB disk");
  });
});
