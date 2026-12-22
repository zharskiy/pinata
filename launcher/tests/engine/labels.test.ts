import { describe, expect, it } from "vitest";
import { isSession } from "../../engine/index.ts";

const MANAGED = { "pinata.managed": "true" };

const withRole = (role: string) => ({ ...MANAGED, "pinata.role": role });

describe("container roles", () => {
  it("counts only an agent as a session, and no container without a role", () => {
    expect(["agent", "relay", "pod", "service"].filter((role) => isSession(withRole(role)))).toEqual([
      "agent",
    ]);
    expect(isSession(MANAGED)).toBe(false);
  });
});
