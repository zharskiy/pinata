import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { launcherPaths, stateLayout } from "../../shared/index.ts";
import { protectedPaths } from "../../workspace/mounts.ts";

describe("what holds egress.hostMcp and its routes", () => {
  it("never mounts the user config, the state dir that holds egress.json or the host agent dir", async () => {
    const home = await mkdtemp(join(tmpdir(), "pinata-host-mcp-"));

    try {
      const paths = launcherPaths({ home, env: {} });
      const guarded = protectedPaths({ home, env: {} });
      const covers = (path: string) => guarded.some((entry) => entry.under && path.startsWith(entry.path));

      expect(covers(paths.userConfigFile)).toBe(true);
      expect(covers(stateLayout(paths.stateDir).proxy.egress)).toBe(true);
      expect(covers(join(home, ".pi", "agent", "mcp.json"))).toBe(true);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});
