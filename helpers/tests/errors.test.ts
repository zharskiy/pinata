import { describe, expect, it } from "vitest";
import { errorMessage, hasErrorCode } from "../index.ts";

describe("errorMessage", () => {
  it("reads an Error's message and turns anything else into text", () => {
    expect(errorMessage(new Error("boom"))).toBe("boom");
    expect(errorMessage("plain")).toBe("plain");
    expect(errorMessage(42)).toBe("42");
    expect(errorMessage(undefined)).toBe("undefined");
  });
});

describe("hasErrorCode", () => {
  it("matches a system error's code and tolerates anything thrown", () => {
    const missing = Object.assign(new Error("gone"), { code: "ENOENT" });

    expect(hasErrorCode(missing, "ENOENT")).toBe(true);
    expect(hasErrorCode(missing, "EEXIST")).toBe(false);
    expect(hasErrorCode(undefined, "ENOENT")).toBe(false);
    expect(hasErrorCode(null, "ENOENT")).toBe(false);
    expect(hasErrorCode("ENOENT", "ENOENT")).toBe(false);
  });
});
