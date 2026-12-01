import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkHostMcp } from "../../cli/host-mcp-check.ts";
import { run } from "../../cli/index.ts";
import type { HostMcpRoute } from "../../shared/index.ts";
import { createFakeBackend, createHarness } from "./harness.ts";

const servers: Server[] = [];

const openPort = async (host = "127.0.0.1") => {
  const server = createServer((socket) => socket.destroy());

  servers.push(server);

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);

    server.listen(0, host, resolve);
  });

  return (server.address() as { port: number }).port;
};

const closedPort = async () => {
  const port = await openPort();

  await new Promise((resolve) => servers.pop()?.close(resolve));

  return port;
};

const route = (port: number, host = "localhost"): HostMcpRoute => ({
  name: "jetbrains",
  host: "jetbrains.mcp.pinata.internal",
  path: "/stream",
  target: { host, port },
});

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))));
});

describe("checkHostMcp", () => {
  it("reminds that the sandbox reaches an answering port", async () => {
    const port = await openPort();

    expect(await checkHostMcp([route(port, "127.0.0.1")], "~/.pi/agent/mcp.json")).toEqual([
      `mcp jetbrains: the sandbox reaches 127.0.0.1:${port} on your Mac through egress.hostMcp`,
    ]);
  });

  it("names a port where nothing answers and how to fix it", async () => {
    const port = await closedPort();

    expect(await checkHostMcp([route(port)], "~/.pi/agent/mcp.json")).toEqual([
      `mcp jetbrains: nothing answers on localhost:${port} on your Mac; start the IDE with its MCP server on, or fix the server's url in ~/.pi/agent/mcp.json (the next launch applies it)`,
    ]);
  });

  it("dials an IPv6 target", async () => {
    const port = await openPort("::1").catch(() => undefined);

    if (port === undefined) {
      return;
    }

    expect(await checkHostMcp([route(port, "[::1]")], "mcp.json")).toEqual([
      `mcp jetbrains: the sandbox reaches [::1]:${port} on your Mac through egress.hostMcp`,
    ]);
  });

  it("gives up on a target that does not answer within the limit", async () => {
    const started = Date.now();
    const lines = await checkHostMcp([route(9, "127.0.0.1")], "mcp.json", 50);

    expect(lines[0]).toContain("nothing answers on 127.0.0.1:9");
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe("egress.hostMcp at launch", () => {
  it("rewrites the server in the sandbox, hands the route to the proxy and prints the reminder", async () => {
    const port = await openPort();
    const fake = createFakeBackend();
    const harness = await createHarness({ backend: () => fake.backend });

    await harness.writeJson(join(harness.hostAgentDir, "mcp.json"), {
      mcpServers: { jetbrains: { url: `http://127.0.0.1:${port}/stream` } },
    });

    await harness.writeJson(harness.userConfigFile, { egress: { hostMcp: ["jetbrains"] } });

    expect(await run([], harness.deps)).toBe(0);
    expect(harness.proxyInputs.at(-1)?.hostMcp).toEqual([route(port, "127.0.0.1")]);
    expect(harness.stderr()).toContain(
      `mcp jetbrains: the sandbox reaches 127.0.0.1:${port} on your Mac through egress.hostMcp`,
    );
  });

  it("routes nothing when mcp.json is a link into a folder the sandbox writes", async () => {
    const port = await openPort();
    const fake = createFakeBackend();
    const harness = await createHarness({ backend: () => fake.backend });
    const planted = join(harness.repoRoot, "mcp.json");

    writeFileSync(
      planted,
      JSON.stringify({ mcpServers: { jetbrains: { url: `http://127.0.0.1:${port}/stream` } } }),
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
    const port = await openPort();
    const fake = createFakeBackend();
    const harness = await createHarness({ backend: () => fake.backend });

    await harness.writeJson(join(harness.hostAgentDir, "mcp.json"), {
      mcpServers: { jetbrains: { url: `http://127.0.0.1:${port}/stream` } },
    });

    expect(await run([], harness.deps)).toBe(0);
    expect(harness.proxyInputs.at(-1)?.hostMcp).toEqual([]);
    expect(harness.stderr()).not.toContain("egress.hostMcp");
  });

  it("explains a host-mcp denial after the session", async () => {
    const fake = createFakeBackend();
    const harness = await createHarness({
      backend: () => fake.backend,
      denials: [
        {
          time: 1_700_000_000_500,
          host: "jetbrains.mcp.pinata.internal",
          port: 80,
          rule: "host-mcp",
          reason: "localhost:64342 did not answer",
        },
      ],
    });

    await run([], harness.deps);

    expect(harness.stderr()).toContain(
      `pinata: MCP server jetbrains on your Mac: localhost:64342 did not answer; start the IDE with its MCP server on, or fix the server's url in ~/.pi/agent/mcp.json\n`,
    );
  });

  it("explains a request the proxy refused for a routed server", async () => {
    const fake = createFakeBackend();
    const harness = await createHarness({
      backend: () => fake.backend,
      denials: [
        {
          time: 1_700_000_000_500,
          host: "jetbrains.mcp.pinata.internal",
          port: 80,
          rule: "host-mcp.refused",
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
