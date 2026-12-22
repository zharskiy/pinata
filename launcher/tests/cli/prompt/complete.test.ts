import { describe, expect, it } from "vitest";
import { completePath } from "../../../cli/prompt/complete.ts";

describe("completePath", () => {
  it("offers nothing and keeps the typed text for a folder it cannot read", () => {
    const failing = () => {
      throw new Error("EACCES");
    };

    expect(completePath("/root/x", "/home/me", failing)).toEqual({ value: "/root/x", matches: [] });
  });
});
