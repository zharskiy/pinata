import { describe, expect, it } from "vitest";
import { counted } from "../index.ts";

describe("counted", () => {
  it("puts the count before the noun, with an irregular plural when given", () => {
    expect(counted(1, "file")).toBe("1 file");
    expect(counted(1200, "file")).toBe("1,200 files");
    expect(counted(2, "repository", "repositories")).toBe("2 repositories");
  });
});
