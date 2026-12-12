import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { handoffRoot } from "../../shared/common/session-prune/index.ts";
import * as shared from "../platform/shared/index.ts";

describe("session-prune's handoff path", () => {
  it("names the same handoff root as platform/shared", () => {
    expect(handoffRoot()).toBe(shared.handoffRoot());
    expect(shared.handoffPath("s-1", { main: true }).startsWith(join(handoffRoot(), "s-1"))).toBe(true);
  });
});
