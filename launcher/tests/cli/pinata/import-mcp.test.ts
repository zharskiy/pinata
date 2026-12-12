import { chmod, lstat, mkdir, readFile, stat, symlink } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { VmInspect } from "../../../vm/index.ts";
import { exists, tempDir, writeJson, writeText } from "../../support/temp-dir.ts";
import { fakeInput, fakeOutput, KEY, press } from "../prompt/fake-tty.ts";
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
    expect(pinata.harness.stdout().split("\n")).toContain(IMPORTED.trimEnd());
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

  it("skips the import, and asks nothing, when PINATA_NO_MCP_IMPORT is set", async () => {
    const pinata = await setUp();
    const { output } = withTty(pinata);

    pinata.harness.deps.env.PINATA_NO_MCP_IMPORT = "1";

    expect(await pinata.run("install")).toBe(0);
    expect(await exists(pinata.mcpJson)).toBe(false);
    expect(output.text()).not.toContain(QUESTION);
    expect(pinata.harness.stdout()).not.toContain("MCP");
  });

  it("warns and writes nothing when mcp.json is invalid", async () => {
    const pinata = await setUp();

    await writeText(pinata.mcpJson, "{");

    expect(await pinata.run("install", "--yes")).toBe(0);

    const printed = pinata.harness.stdout().length;

    expect(pinata.harness.stdout().split("\n")).toContain(
      "! ~/.pi/agent/mcp.json: invalid JSON at line 1, column 2; no MCP servers imported, fix it and run pinata install again",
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
    expect(pinata.harness.stdout().split("\n")).toContain(
      "! cannot read ~/.claude.json: invalid JSON; its MCP servers were not imported",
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
    const codexHome = tempDir("codex");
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
    expect(pinata.harness.stdout().split("\n")).toContain(
      "! ~/.pi/agent/mcp.json: cannot be read; no MCP servers imported",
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
    expect(pinata.harness.stdout().split("\n")).toContain(
      `! ${join(codexHome, "config.toml")} is in a folder a sandbox can write; its MCP servers were not imported`,
    );
  });

  it("skips a CODEX_HOME in the host sessions dir, which a sandbox can write", async () => {
    const pinata = await setUp();
    const codexHome = join(pinata.harness.hostAgentDir, "sessions", "--repo--", "codex");

    pinata.harness.deps.env.CODEX_HOME = codexHome;

    await writeText(join(codexHome, "config.toml"), '[mcp_servers.docs]\ncommand = "docs"\n');

    expect(await pinata.run("install", "--yes")).toBe(0);
    expect(await serversOf(pinata.mcpJson)).toEqual({ github: GITHUB, linear: LINEAR });
    expect(pinata.harness.stdout().split("\n")).toContain(
      "! ~/.pi/agent/sessions/--repo--/codex/config.toml is in a folder a sandbox can write; its MCP servers were not imported",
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

  it("skips it and says why while nothing answers, then imports it once the server is up", async () => {
    const port = await freePort();
    const sse = `http://127.0.0.1:${port}/sse`;
    const stream = `http://127.0.0.1:${port}/stream`;
    const pinata = await withSource(sse);

    expect(await pinata.run("install", "--yes")).toBe(0);
    expect((await serversOf(pinata.mcpJson)).jetbrains).toBeUndefined();
    expect(pinata.harness.stdout()).toContain(
      `Skipped MCP server jetbrains from ~/.claude.json (user scope): uses the legacy SSE transport, which pi does not support, and nothing answered at http://127.0.0.1:${port}/mcp or ${stream}; start the IDE with its MCP server on and run pinata install again\n`,
    );

    await upstream(port);

    expect(await rerunPrints(pinata)).toContain(`Imported MCP servers jetbrains from ~/.claude.json`);
    expect((await serversOf(pinata.mcpJson)).jetbrains).toEqual({ url: stream });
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

  it("never probes a remote SSE server and skips it", async () => {
    await upstream();

    const before = upstream.requests;
    const pinata = await withSource("https://x.invalid/sse");

    expect(await pinata.run("install", "--yes")).toBe(0);
    expect(upstream.requests).toBe(before);
    expect((await serversOf(pinata.mcpJson)).jetbrains).toBeUndefined();
    expect(pinata.harness.stdout()).toContain("often https://x.invalid/mcp\n");
  });
});

const QUESTION = "Import MCP servers into pi from";

const withTty = (pinata: Awaited<ReturnType<typeof setUp>>) => {
  const input = fakeInput();
  const output = fakeOutput(100, 40);

  pinata.harness.deps.terminal = { ...pinata.harness.deps.terminal, stdin: input, stderr: output };
  pinata.harness.deps.env.LANG = "en_US.UTF-8";

  return { input, output };
};

const asked = (output: ReturnType<typeof fakeOutput>) =>
  vi.waitFor(() => expect(output.screen.lines().join("\n")).toContain(QUESTION), {
    interval: 5,
    timeout: 5000,
  });

const installAnswering = async (pinata: Awaited<ReturnType<typeof setUp>>, ...keys: string[]) => {
  const { input, output } = withTty(pinata);
  const code = pinata.run("install");

  await asked(output);

  await press(input, ...keys);

  return { code: await code, output };
};

describe("pinata install's MCP source question", () => {
  it("lists the found sources in order, all ticked, then Nothing, and imports them all on Enter", async () => {
    const pinata = await setUp();
    const { input, output } = withTty(pinata);
    const code = pinata.run("install");

    await asked(output);

    expect(output.screen.lines().slice(-9, -2)).toEqual([
      `◆  ${QUESTION}`,
      "│  Their user-scope servers are copied into ~/.pi/agent/mcp.json.",
      "│",
      "│  › ◼ Claude Code",
      "│    ◼ Cursor",
      "│    ◼ Codex",
      "│    ◻ Nothing",
    ]);

    await press(input, KEY.enter);

    expect(await code).toBe(0);
    expect(await serversOf(pinata.mcpJson)).toEqual({ github: GITHUB, linear: LINEAR, docs: DOCS });
  });

  it("imports only the ticked sources", async () => {
    const pinata = await setUp();
    const { code } = await installAnswering(pinata, KEY.down, KEY.space, KEY.enter);

    expect(code).toBe(0);
    expect(await serversOf(pinata.mcpJson)).toEqual({ github: GITHUB, docs: DOCS });
    expect(pinata.harness.stdout()).toContain(
      "ok Imported MCP servers github, docs from ~/.claude.json (user scope), ~/.codex/config.toml into ~/.pi/agent/mcp.json\n",
    );
  });

  it("imports nothing when Nothing is ticked", async () => {
    const pinata = await setUp();
    const { code } = await installAnswering(pinata, KEY.end, KEY.space, KEY.enter);

    expect(code).toBe(0);
    expect(await exists(pinata.mcpJson)).toBe(false);
  });

  it("imports nothing when every box is cleared", async () => {
    const pinata = await setUp();
    const { code } = await installAnswering(
      pinata,
      KEY.space,
      KEY.down,
      KEY.space,
      KEY.down,
      KEY.space,
      KEY.enter,
    );

    expect(code).toBe(0);
    expect(await exists(pinata.mcpJson)).toBe(false);
  });

  it("offers only the sources that have servers", async () => {
    const pinata = await setUp();

    await writeJson(join(pinata.home, ".cursor", "mcp.json"), { mcpServers: {} });

    const { input, output } = withTty(pinata);
    const code = pinata.run("install");

    await asked(output);

    expect(output.screen.lines().slice(-5, -2)).toEqual([
      "│  › ◼ Claude Code",
      "│    ◼ Codex",
      "│    ◻ Nothing",
    ]);

    await press(input, KEY.enter);

    expect(await code).toBe(0);
  });

  it("asks in plain mode with PINATA_PLAIN", async () => {
    const pinata = await setUp();

    pinata.harness.deps.env.PINATA_PLAIN = "1";

    const { input, output } = withTty(pinata);
    const code = pinata.run("install");

    await vi.waitFor(() => expect(output.screen.lines().at(-1)).toBe("Choose numbers [1 2 3]:"), {
      interval: 5,
      timeout: 5000,
    });

    expect(output.screen.lines().slice(-7, -1)).toEqual([
      QUESTION,
      "Their user-scope servers are copied into ~/.pi/agent/mcp.json.",
      "  1) [x] Claude Code",
      "  2) [x] Cursor",
      "  3) [x] Codex",
      "  4) [ ] Nothing",
    ]);

    input.write("3\r");

    expect(await code).toBe(0);
    expect(await serversOf(pinata.mcpJson)).toEqual({ docs: DOCS });
  });

  it("stops install with 130 when cancelled, importing nothing", async () => {
    const pinata = await setUp();
    const { code, output } = await installAnswering(pinata, KEY.escape);

    expect(code).toBe(130);
    expect(await exists(pinata.mcpJson)).toBe(false);
    expect(output.screen.lines().join("\n")).toContain("Cancelled. No MCP servers were imported");
    expect(pinata.harness.stdout()).not.toContain("Pinata is installed");
  });

  it("stops install with 130 on ctrl-c", async () => {
    const pinata = await setUp();
    const { code } = await installAnswering(pinata, KEY.ctrlC);

    expect(code).toBe(130);
    expect(await exists(pinata.mcpJson)).toBe(false);
  });

  it("asks nothing and imports every found source with --yes, in CI or without a terminal", async () => {
    const yes = await setUp();
    const ci = await setUp();
    const piped = await setUp();

    withTty(yes);

    withTty(ci);

    ci.harness.deps.env.CI = "true";

    expect(await yes.run("install", "--yes")).toBe(0);
    expect(await ci.run("install")).toBe(0);
    expect(await piped.run("install")).toBe(0);
    expect(await serversOf(yes.mcpJson)).toEqual({ github: GITHUB, linear: LINEAR, docs: DOCS });
    expect(await serversOf(ci.mcpJson)).toEqual({ github: GITHUB, linear: LINEAR, docs: DOCS });
    expect(await serversOf(piped.mcpJson)).toEqual({ github: GITHUB, linear: LINEAR, docs: DOCS });
  });

  it("asks nothing with --no-mcp-import or when no source has servers", async () => {
    const skipped = await setUp();
    const empty = await createPinata({ vm: { inspect: async () => RUNNING } });
    const first = withTty(skipped);
    const second = withTty({ ...empty, mcpJson: "" });

    expect(await skipped.run("install", "--no-mcp-import")).toBe(0);
    expect(await empty.run("install")).toBe(0);
    expect(await exists(skipped.mcpJson)).toBe(false);
    expect(first.output.text()).not.toContain(QUESTION);
    expect(second.output.text()).not.toContain(QUESTION);
  });
});
