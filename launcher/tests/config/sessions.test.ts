import { describe, expect, it } from "vitest";
import { configProblem } from "../../config/validate.ts";

describe("env.set and the launcher's pi directory variables", () => {
  it("refuses PI_CODING_AGENT_SESSION_DIR and PI_CODING_AGENT_DIR", () => {
    expect(configProblem({ env: { set: { PI_CODING_AGENT_SESSION_DIR: "/tmp/s" } } })).toBe(
      'config: env.set["PI_CODING_AGENT_SESSION_DIR"] is set by pinata and cannot be set',
    );
    expect(configProblem({ env: { set: { EDITOR: "vi", PI_CODING_AGENT_DIR: "/tmp/a" } } })).toBe(
      'config: env.set["PI_CODING_AGENT_DIR"] is set by pinata and cannot be set',
    );
  });
});
