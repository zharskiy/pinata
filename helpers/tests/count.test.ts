import { describe, expect, it } from "vitest";
import { counted, noun } from "../index.ts";

describe("noun", () => {
  it("takes the singular for one and the plural otherwise", () => {
    expect(noun(1, "file")).toBe("file");
    expect(noun(0, "file")).toBe("files");
    expect(noun(2, "is", "are")).toBe("are");
  });
});

describe("counted", () => {
  it("puts the count before the noun, with an irregular plural when given", () => {
    expect(counted(1, "file")).toBe("1 file");
    expect(counted(1200, "file")).toBe("1,200 files");
    expect(counted(2, "repository", "repositories")).toBe("2 repositories");
  });
});
