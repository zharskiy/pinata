import { chmod, lstat, mkdir, readFile, stat, symlink } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { VmInspect } from "../../../backend/index.ts";
import { exists, tempDir, writeJson, writeText } from "../../support/temp-dir.ts";
import { createPinata, writePackages } from "./support.ts";

const RUNNING: VmInspect = { state: "running", size: { cpus: 4, memoryGiB: 8, diskGiB: 60 }, shares: [] };

const GITHUB = { command: "gh" };

const LINEAR = { url: "https://linear.test/mcp" };

const DOCS = { command: "docs" };

const NOTHING_CHANGED = "Pinata is already installed. Nothing changed.\n";

const IMPORTED =
  "ok Imported MCP servers github, linear, docs from ~/.claude.json (user scope), ~/.cursor/mcp.json, ~/.codex/config.toml into ~/.pi/agent/mcp.json\n";

const setUp = async () => {
  const pinata = await createPinata({ vm: { inspect: async () => RUNNING } });

  await writeJson(join(pinata.home, ".claude.json"), { mcpServers: { github: GITHUB } });

  await writeJson(join(pinata.home, ".cursor", "mcp.json"), { mcpServers: { linear: LINEAR } });

  await writeText(join(pinata.home, ".codex", "config.toml"), '[mcp_servers.docs]\ncommand = "docs"\n');

  return { ...pinata, mcpJson: join(pinata.harness.hostAgentDir, "mcp.json") };
};

const serversOf = async (file: string) => JSON.parse(await readFile(file, "utf8")).mcpServers;

const INITIALIZED = {
  jsonrpc: "2.0",
  id: 1,
  result: { protocolVersion: "2025-03-26", capabilities: {}, serverInfo: { name: "IDE", version: "1" } },
};

const upstreams: Server[] = [];

afterEach(async () => {
  await Promise.all(upstreams.splice(0).map((server) => new Promise((resolve) => server.close(resolve))));
});

const upstream = async (port = 0) => {
  const server = createServer((request, response) => {
    upstream.requests += 1;

    if (request.url !== "/stream" || request.method !== "POST") {
      response.writeHead(404).end();

      return;
    }

    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify(INITIALIZED));
  });

  upstreams.push(server);

  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));

  return (server.address() as AddressInfo).port;
};

upstream.requests = 0;

const freePort = async () => {
  const port = await upstream();

  await new Promise((resolve) => upstreams.pop()?.close(resolve));

  return port;
};

describe("pinata install's MCP import", () => {
  it("imports the user-scope servers of every app into the host agent dir's mcp.json", async () => {
    const pinata = await setUp();

    expect(await pinata.run("install", "--yes")).toBe(0);
    expect(await serversOf(pinata.mcpJson)).toEqual({ github: GITHUB, linear: LINEAR, docs: DOCS });
    expect(pinata.harness.stdout()).toContain(`\n${IMPORTED}`);
    expect(pinata.harness.stderr()).toBe("");
  });

  it("prints a server's conversion notes under the line", async () => {
    const pinata = await setUp();

    await writeJson(join(pinata.home, ".claude.json"), {
      mcpServers: { github: { ...GITHUB, timeout: 30000 } },
    });

    expect(await pinata.run("install", "--yes")).toBe(0);
    expect(pinata.harness.stdout()).toContain(`${IMPORTED}  github: timeout 30000 ms became 30 s\n`);
  });

  it("stays silent and changes nothing on a rerun", async () => {
    const pinata = await setUp();

    expect(await pinata.run("install", "--yes")).toBe(0);

    const before = await readFile(pinata.mcpJson, "utf8");
    const printed = pinata.harness.stdout().length;

    expect(await pinata.run("install", "--yes")).toBe(0);
    expect(pinata.harness.stdout().slice(printed)).toBe(NOTHING_CHANGED);
    expect(await readFile(pinata.mcpJson, "utf8")).toBe(before);
  });

  it("leaves existing servers alone and adds only new ones", async () => {
    const pinata = await setUp();
    const mine = { command: "my-gh" };

    await writeJson(pinata.mcpJson, { mcpServers: { github: mine } });

    expect(await pinata.run("install", "--yes")).toBe(0);
    expect(await serversOf(pinata.mcpJson)).toEqual({ github: mine, linear: LINEAR, docs: DOCS });
    expect(pinata.harness.stdout()).toContain(
      "ok Imported MCP servers linear, docs from ~/.cursor/mcp.json, ~/.codex/config.toml into ~/.pi/agent/mcp.json\n",
    );
  });

  it("skips the import with --no-mcp-import", async () => {
    const pinata = await setUp();

    expect(await pinata.run("install", "--yes", "--no-mcp-import")).toBe(0);
    expect(await exists(pinata.mcpJson)).toBe(false);
    expect(pinata.harness.stdout()).not.toContain("MCP");
  });

  it("warns and writes nothing when mcp.json is invalid", async () => {
    const pinata = await setUp();

    await writeText(pinata.mcpJson, "{");

    expect(await pinata.run("install", "--yes")).toBe(0);

    const printed = pinata.harness.stdout().length;

    expect(pinata.harness.stdout()).toContain(
      "\n! ~/.pi/agent/mcp.json: invalid JSON at line 1, column 2; no MCP servers imported, fix it and run pinata install again\n",
    );
    expect(await readFile(pinata.mcpJson, "utf8")).toBe("{");
    expect(await pinata.run("install", "--yes")).toBe(0);
    expect(pinata.harness.stdout().slice(printed)).toMatch(new RegExp(`\n\n${NOTHING_CHANGED}$`));
  });

  it("imports the other apps when one file cannot be read, without printing its text", async () => {
    const pinata = await setUp();
    const claudeJson = join(pinata.home, ".claude.json");

    await writeText(claudeJson, '{"mcpServers": secret-token}');

    expect(await pinata.run("install", "--yes")).toBe(0);
    expect(await serversOf(pinata.mcpJson)).toEqual({ linear: LINEAR, docs: DOCS });
    expect(pinata.harness.stdout()).toContain(
      "\n! cannot read ~/.claude.json: invalid JSON; its MCP servers were not imported\n",
    );
    expect(pinata.harness.stdout()).not.toContain("secret-token");
  });

  it("writes a new mcp.json private and keeps an existing file's mode", async () => {
    const created = await setUp();
    const existing = await setUp();

    await writeJson(existing.mcpJson, {});

    await chmod(existing.mcpJson, 0o644);

    expect(await created.run("install", "--yes")).toBe(0);
    expect(await existing.run("install", "--yes")).toBe(0);
    expect((await stat(created.mcpJson)).mode & 0o777).toBe(0o600);
    expect((await stat(existing.mcpJson)).mode & 0o777).toBe(0o644);
  });

  it("writes through a linked mcp.json", async () => {
    const pinata = await setUp();
    const elsewhere = join(pinata.harness.root, "elsewhere.json");

    await writeJson(elsewhere, {});

    await symlink(elsewhere, pinata.mcpJson);

    expect(await pinata.run("install", "--yes")).toBe(0);
    expect((await lstat(pinata.mcpJson)).isSymbolicLink()).toBe(true);
    expect(await serversOf(elsewhere)).toEqual({ github: GITHUB, linear: LINEAR, docs: DOCS });
  });

  it("leaves out the Codex app's own servers and imports the user's", async () => {
    const pinata = await setUp();

    await writeText(
      join(pinata.home, ".codex", "config.toml"),
      [
        "[mcp_servers.computer-use]",
        'command = "./Codex Computer Use.app/Contents/MacOS/client"',
        'args = ["mcp"]',
        'cwd = "."',
        "enabled = false",
        "[mcp_servers.docs]",
        'command = "docs"',
      ].join("\n"),
    );

    expect(await pinata.run("install", "--yes")).toBe(0);
    expect(await serversOf(pinata.mcpJson)).toEqual({ github: GITHUB, linear: LINEAR, docs: DOCS });
  });

  it("reads Codex's user file from CODEX_HOME", async () => {
    const codexHome = await tempDir("codex");
    const pinata = await createPinata({
      vm: { inspect: async () => RUNNING },
      env: { CODEX_HOME: codexHome },
    });

    await writeText(join(codexHome, "config.toml"), '[mcp_servers.docs]\ncommand = "docs"\n');

    expect(await pinata.run("install", "--yes")).toBe(0);
    expect(await serversOf(join(pinata.harness.hostAgentDir, "mcp.json"))).toEqual({ docs: DOCS });
    expect(pinata.harness.stdout()).toContain(
      `ok Imported MCP servers docs from ${join(codexHome, "config.toml")} into ~/.pi/agent/mcp.json\n`,
    );
  });

  it("prints neither a default value nor a control character from a source file", async () => {
    const pinata = await setUp();

    await writeJson(join(pinata.home, ".claude.json"), {
      mcpServers: {
        github: { url: "https://gh.test/mcp", headers: { T: `\${X:-secret-default}` }, "\x1b[2Jkey": 1 },
      },
    });

    expect(await pinata.run("install", "--yes")).toBe(0);
    expect(pinata.harness.stdout()).toContain("  github: dropped [2Jkey: pi has no such field\n");
    expect(pinata.harness.stdout()).not.toContain("secret-default");
    expect(pinata.harness.stdout()).not.toContain("\x1b");
  });

  it("warns and still installs when mcp.json is a directory", async () => {
    const pinata = await setUp();

    await mkdir(pinata.mcpJson, { recursive: true });

    expect(await pinata.run("install", "--yes")).toBe(0);
    expect(pinata.harness.stdout()).toContain(
      "\n! ~/.pi/agent/mcp.json: cannot be read; no MCP servers imported\n",
    );
  });

  it("warns and still installs when mcp.json cannot be written", async () => {
    const pinata = await setUp();

    await writePackages(pinata.harness.hostAgentDir, [pinata.packageDir]);

    await chmod(pinata.harness.hostAgentDir, 0o555);

    const code = await pinata.run("install", "--yes");

    await chmod(pinata.harness.hostAgentDir, 0o755);

    expect(code).toBe(0);
    expect(pinata.harness.stdout()).toMatch(
      /^! ~\/\.pi\/agent\/mcp\.json: cannot be written \(.*EACCES.*\); no MCP servers imported\n/,
    );
    expect(await exists(pinata.mcpJson)).toBe(false);
  });

  it("writes no mcp.json when install refuses", async () => {
    const pinata = await setUp();

    await writeText(pinata.shim, "#!/bin/sh\necho mine\n");

    expect(await pinata.run("install", "--yes")).toBe(1);
    expect(await exists(pinata.mcpJson)).toBe(false);
  });

  it("replaces a dangling mcp.json link with a regular file", async () => {
    const pinata = await setUp();

    await mkdir(pinata.harness.hostAgentDir, { recursive: true });

    await symlink(join(pinata.harness.root, "missing.json"), pinata.mcpJson);

    expect(await pinata.run("install", "--yes")).toBe(0);
    expect((await lstat(pinata.mcpJson)).isFile()).toBe(true);
    expect(await serversOf(pinata.mcpJson)).toEqual({ github: GITHUB, linear: LINEAR, docs: DOCS });
  });

  it("skips a CODEX_HOME a sandbox can write, with a warning", async () => {
    const pinata = await setUp();
    const codexHome = join(pinata.harness.repoRoot, "codex");

    pinata.harness.deps.env.CODEX_HOME = codexHome;

    await writeText(join(codexHome, "config.toml"), '[mcp_servers.docs]\ncommand = "docs"\n');

    expect(await pinata.run("install", "--yes")).toBe(0);
    expect(await serversOf(pinata.mcpJson)).toEqual({ github: GITHUB, linear: LINEAR });
    expect(pinata.harness.stdout()).toContain(
      `\n! ${join(codexHome, "config.toml")} is in a folder a sandbox can write; its MCP servers were not imported\n`,
    );
  });
});

describe("pinata install's import of a local legacy SSE server", () => {
  const withSource = async (url: string) => {
    const pinata = await setUp();

    await writeJson(join(pinata.home, ".claude.json"), { mcpServers: { jetbrains: { url } } });

    return pinata;
  };

  const rerunPrints = async (pinata: Awaited<ReturnType<typeof setUp>>) => {
    const printed = pinata.harness.stdout().length;

    expect(await pinata.run("install", "--yes")).toBe(0);

    return pinata.harness.stdout().slice(printed);
  };

  it("imports it at the sibling url that answered as an MCP server", async () => {
    const port = await upstream();
    const sse = `http://127.0.0.1:${port}/sse`;
    const stream = `http://127.0.0.1:${port}/stream`;
    const pinata = await withSource(sse);

    expect(await pinata.run("install", "--yes")).toBe(0);
    expect((await serversOf(pinata.mcpJson)).jetbrains).toEqual({ url: stream });
    expect(pinata.harness.stdout()).toContain(
      `  jetbrains: url ${sse} became ${stream}, which answered as an MCP server\n`,
    );
    expect(await rerunPrints(pinata)).toBe(NOTHING_CHANGED);
  });

  it("adds it disabled when nothing answers, then repairs it once the server is up", async () => {
    const port = await freePort();
    const sse = `http://127.0.0.1:${port}/sse`;
    const stream = `http://127.0.0.1:${port}/stream`;
    const pinata = await withSource(sse);

    expect(await pinata.run("install", "--yes")).toBe(0);
    expect((await serversOf(pinata.mcpJson)).jetbrains).toEqual({ url: sse, enabled: false });
    expect(pinata.harness.stdout()).toContain(
      `  jetbrains: uses the legacy SSE transport, which pi does not support, and nothing answered at http://127.0.0.1:${port}/mcp or ${stream}, so it was added disabled; start the app that serves it (a JetBrains IDE with its MCP server on) and run pinata install again\n`,
    );
    expect(await rerunPrints(pinata)).toBe(NOTHING_CHANGED);

    await upstream(port);

    expect(await rerunPrints(pinata)).toContain(
      `ok Repaired MCP server jetbrains in ~/.pi/agent/mcp.json: url ${sse} became ${stream}, which answered as an MCP server\n`,
    );
    expect((await serversOf(pinata.mcpJson)).jetbrains).toEqual({ url: stream });
    expect(await rerunPrints(pinata)).toBe(NOTHING_CHANGED);
  });

  it("repairs a hand-written entry without any source servers, keeping its other fields", async () => {
    const port = await upstream();
    const pinata = await createPinata({ vm: { inspect: async () => RUNNING } });
    const mcpJson = join(pinata.harness.hostAgentDir, "mcp.json");

    await writeJson(mcpJson, {
      mcpServers: { jetbrains: { url: `http://127.0.0.1:${port}/sse`, timeout: 5 } },
    });

    expect(await pinata.run("install", "--yes")).toBe(0);
    expect(await serversOf(mcpJson)).toEqual({
      jetbrains: { url: `http://127.0.0.1:${port}/stream`, timeout: 5 },
    });
    expect(pinata.harness.stdout()).toContain("ok Repaired MCP server jetbrains in ~/.pi/agent/mcp.json");
  });

  it("keeps a disabled hand-written entry disabled when it repairs it, and says so", async () => {
    const port = await upstream();
    const pinata = await createPinata({ vm: { inspect: async () => RUNNING } });
    const mcpJson = join(pinata.harness.hostAgentDir, "mcp.json");
    const sse = `http://127.0.0.1:${port}/sse`;
    const stream = `http://127.0.0.1:${port}/stream`;

    await writeJson(mcpJson, { mcpServers: { jetbrains: { url: sse, enabled: false } } });

    expect(await pinata.run("install", "--yes")).toBe(0);
    expect(await serversOf(mcpJson)).toEqual({ jetbrains: { url: stream, enabled: false } });
    expect(pinata.harness.stdout()).toContain(
      `ok Repaired MCP server jetbrains in ~/.pi/agent/mcp.json: url ${sse} became ${stream}, which answered as an MCP server; it is still disabled, remove "enabled": false to use it\n`,
    );
  });

  it("never probes a remote SSE server and adds it disabled", async () => {
    await upstream();

    const before = upstream.requests;
    const pinata = await withSource("https://x.invalid/sse");

    expect(await pinata.run("install", "--yes")).toBe(0);
    expect(upstream.requests).toBe(before);
    expect((await serversOf(pinata.mcpJson)).jetbrains).toEqual({
      url: "https://x.invalid/sse",
      enabled: false,
    });
    expect(pinata.harness.stdout()).toContain(
      `  jetbrains: uses the legacy SSE transport, which pi does not support, so it was added disabled; set its url to the server's streamable HTTP URL, often https://x.invalid/mcp, then remove "enabled": false\n`,
    );
  });
});
