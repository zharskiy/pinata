import { describe, expect, it } from "vitest";
import { configProblem } from "../../config/index.ts";

describe("removed config keys", () => {
  it("names the replacement of a removed key", () => {
    expect(configProblem({ resources: { cpus: 2 } })).toBe(
      "config: resources.cpus was removed: delete it; vm.cpus sizes the VM the sandbox runs in",
    );
  });
});
