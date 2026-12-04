import { describe, expect, it } from "vitest";
import { configVolumeName } from "../../container/names.ts";

describe("configVolumeName", () => {
  it("keeps the name that holds a service's data from earlier versions", () => {
    expect(configVolumeName("/state", "dbdata")).toBe("pinata-shared-7ac1387d11b1-3ae41382");
  });
});
