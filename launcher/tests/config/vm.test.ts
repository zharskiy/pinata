import { describe, expect, it } from "vitest";
import { configProblem } from "../../config/validate.ts";

describe("the vm key", () => {
  it("accepts whole numbers within bounds", () => {
    expect(configProblem({ vm: { cpus: 4, memoryGiB: 8, diskGiB: 80 } })).toBeUndefined();
    expect(configProblem({ vm: { cpus: 1, memoryGiB: 2, diskGiB: 20 } })).toBeUndefined();
    expect(configProblem({ vm: { cpus: 64, memoryGiB: 256, diskGiB: 2048 } })).toBeUndefined();
  });

  it.each([
    [{ cpus: 0 }, "vm.cpus must be at least 1"],
    [{ cpus: 65 }, "vm.cpus must be at most 64"],
    [{ cpus: 2.5 }, "vm.cpus must be a whole number"],
    [{ memoryGiB: 1 }, "vm.memoryGiB must be at least 2"],
    [{ memoryGiB: 257 }, "vm.memoryGiB must be at most 256"],
    [{ diskGiB: 10 }, "vm.diskGiB must be at least 20"],
    [{ diskGiB: 4096 }, "vm.diskGiB must be at most 2048"],
    [{ diskGiB: "80" }, "vm.diskGiB must be a number"],
  ])("refuses %j", (vm, message) => {
    expect(configProblem({ vm })).toBe(`config: ${message}`);
  });
});
