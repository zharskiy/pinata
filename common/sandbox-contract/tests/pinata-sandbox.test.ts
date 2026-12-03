import { describe, expect, it } from "vitest";
import { LAUNCH_ID_VARIABLE, pinataSandbox, SANDBOX_VALUE, SANDBOX_VARIABLE } from "../contract.ts";

describe("pinataSandbox", () => {
  it("is undefined outside pinata's sandbox, whatever else is set", () => {
    expect(pinataSandbox({})).toBeUndefined();
    expect(pinataSandbox({ PINATA: "0", PINATA_LAUNCH_ID: "abc" })).toBeUndefined();
  });

  it("reads the session folder and the launch id inside", () => {
    const env = {
      PINATA: "1",
      PI_CODING_AGENT_SESSION_DIR: "/agent/sessions/--p--",
      PINATA_LAUNCH_ID: "0f3a",
    };

    expect(pinataSandbox(env)).toEqual({ sessionDir: "/agent/sessions/--p--", launchId: "0f3a" });
    expect(pinataSandbox({ PINATA: "1" })).toEqual({ sessionDir: undefined, launchId: undefined });
  });

  it("drops a relative session folder and a launch id that is not one file name part", () => {
    const env = { PINATA: "1", PI_CODING_AGENT_SESSION_DIR: "sessions", PINATA_LAUNCH_ID: "a.b/c" };

    expect(pinataSandbox(env)).toEqual({ sessionDir: undefined, launchId: undefined });
  });

  it("names the variables pinata sets", () => {
    expect(pinataSandbox({ [SANDBOX_VARIABLE]: SANDBOX_VALUE, [LAUNCH_ID_VARIABLE]: "0f3a" })).toEqual({
      sessionDir: undefined,
      launchId: "0f3a",
    });
    expect([SANDBOX_VARIABLE, SANDBOX_VALUE, LAUNCH_ID_VARIABLE]).toEqual([
      "PINATA",
      "1",
      "PINATA_LAUNCH_ID",
    ]);
  });
});
