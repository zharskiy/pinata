import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { run } from "../../cli/index.ts";
import { createFakeBackend, createHarness } from "./harness.ts";

describe("egress.hostMcp at launch", () => {
  it("rewrites the server in the sandbox, hands the route to the proxy and prints the reminder", async () => {
    const fake = createFakeBackend();
    const harness = await createHarness({ backend: () => fake.backend });

    await harness.writeJson(join(harness.hostAgentDir, "mcp.json"), {
      mcpServers: { jetbrains: { url: "http://127.0.0.1:64342/stream" } },
    });

    await harness.writeJson(harness.userConfigFile, { egress: { hostMcp: ["jetbrains"] } });

    expect(await run([], harness.deps)).toBe(0);
    expect(harness.proxyInputs.at(-1)?.hostMcp).toEqual([
      {
        name: "jetbrains",
        host: "jetbrains.mcp.pinata.internal",
        path: "/stream",
        target: { host: "127.0.0.1", port: 64342 },
      },
    ]);
    expect(harness.stderr()).toContain(
      "mcp jetbrains: the sandbox reaches 127.0.0.1:64342 on your Mac through egress.hostMcp",
    );
  });

  it("routes nothing when mcp.json is a link into a folder the sandbox writes", async () => {
    const fake = createFakeBackend();
    const harness = await createHarness({ backend: () => fake.backend });
    const planted = join(harness.repoRoot, "mcp.json");

    writeFileSync(
      planted,
      JSON.stringify({ mcpServers: { jetbrains: { url: "http://127.0.0.1:64342/stream" } } }),
    );

    mkdirSync(harness.hostAgentDir, { recursive: true });

    symlinkSync(planted, join(harness.hostAgentDir, "mcp.json"));

    await harness.writeJson(harness.userConfigFile, { egress: { hostMcp: ["jetbrains"] } });

    expect(await run([], harness.deps)).toBe(0);
    expect(harness.proxyInputs.at(-1)?.hostMcp).toEqual([]);
    expect(harness.stderr()).toContain(
      "egress.hostMcp: ~/.pi/agent/mcp.json lies in a folder a sandbox can write, so no MCP server on your Mac is routed; move the file out of it",
    );
  });

  it("routes nothing and prints nothing about it when egress.hostMcp is empty", async () => {
    const fake = createFakeBackend();
    const harness = await createHarness({ backend: () => fake.backend });

    await harness.writeJson(join(harness.hostAgentDir, "mcp.json"), {
      mcpServers: { jetbrains: { url: "http://127.0.0.1:64342/stream" } },
    });

    expect(await run([], harness.deps)).toBe(0);
    expect(harness.proxyInputs.at(-1)?.hostMcp).toEqual([]);
    expect(harness.stderr()).not.toContain("egress.hostMcp");
  });

  it("explains a host-mcp denial after the session with its own reason", async () => {
    const fake = createFakeBackend();
    const harness = await createHarness({
      backend: () => fake.backend,
      denials: [
        {
          time: 1_700_000_000_500,
          host: "jetbrains.mcp.pinata.internal",
          port: 80,
          rule: "host-mcp",
          reason: "only its url's path /stream is forwarded",
        },
      ],
    });

    await run([], harness.deps);

    expect(harness.stderr()).toContain(
      "pinata: MCP server jetbrains on your Mac: only its url's path /stream is forwarded\n",
    );
  });
});
