import { describe, expect, it } from "vitest";
import { SANDBOX_MARKERS } from "../common/session-prune/index.ts";
import { SANDBOX_PRUNE_MARKERS } from "../launcher/shared/index.ts";

describe("prune markers", () => {
  it("has pinata's sweep remove the folder where prune in a sandbox keeps its markers", () => {
    expect(SANDBOX_PRUNE_MARKERS).toBe(SANDBOX_MARKERS);
  });
});
