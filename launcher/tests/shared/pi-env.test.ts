import { describe, expect, it } from "vitest";
import { isLauncherSetVariable } from "../../shared/index.ts";

describe("isLauncherSetVariable", () => {
  it.each([
    "PI_CODING_AGENT_DIR",
    "HTTPS_PROXY",
    "Https_Proxy",
    "PINATA_LAUNCH_ID",
    "PI_SELF_UPDATE_COMMAND",
  ])("is true for %s", (name) => {
    expect(isLauncherSetVariable(name)).toBe(true);
  });

  it.each(["TERM", "path", "PINATA_PROXY_TOKEN"])("is false for %s", (name) => {
    expect(isLauncherSetVariable(name)).toBe(false);
  });
});
