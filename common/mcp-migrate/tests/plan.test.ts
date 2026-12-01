import { describe, expect, it } from "vitest";
import type { Migrator, Servers } from "../migrator.ts";
import { claude } from "../migrators/claude.ts";
import { codex } from "../migrators/codex.ts";
import { cursor } from "../migrators/cursor.ts";
import { loopbackSseUrls, planImport } from "../plan.ts";
import { needsSignIn, sseSiblings } from "../server.ts";

const places = { home: "/home/me", cwd: "/work", env: {} };

const origin = (label: string, servers: Servers, migrator: Migrator = claude) => ({
  label,
  servers,
  convert: migrator.convert,
});

const target = (text?: string) => ({ label: "mcp.json", text });

describe("import plan", () => {
  it("adds converted servers and keeps the rest of the file", () => {
    const plan = planImport(
      [origin(".mcp.json", { docs: { type: "http", url: "https://x.test/mcp" } })],
      target('{\n    "autoEnableCodemode": false,\n    "mcpServers": { "old": { "command": "old" } }\n}\n'),
      places,
    );

    expect(plan.added.map((entry) => entry.name)).toEqual(["docs"]);
    expect(JSON.parse(plan.text ?? "")).toEqual({
      autoEnableCodemode: false,
      mcpServers: { old: { command: "old" }, docs: { type: "http", url: "https://x.test/mcp" } },
    });
    expect(plan.text).toMatch(/^\{\n {4}"autoEnableCodemode"/);
  });

  it("creates the file content when there is none", () => {
    const plan = planImport([origin("a", { one: { command: "x" } }, cursor)], target(), places);

    expect(plan.text).toBe('{\n  "mcpServers": {\n    "one": {\n      "command": "x"\n    }\n  }\n}\n');
  });

  it("never overwrites an existing server, also when names differ only in - and _", () => {
    const plan = planImport(
      [origin("a", { same: { command: "new" }, "my-tool": { command: "new" } })],
      target('{"mcpServers":{"same":{"command":"old"},"my_tool":{"command":"old"}}}'),
      places,
    );

    expect(plan.added).toEqual([]);
    expect(plan.text).toBeUndefined();
    expect(plan.skipped).toEqual([
      { name: "same", origin: "a", reason: "already in mcp.json, left unchanged", present: true },
      {
        name: "my-tool",
        origin: "a",
        reason: 'pi treats it as the same server as "my_tool" in mcp.json, left unchanged',
        present: true,
      },
    ]);
  });

  it("lets the first source win for a name defined twice", () => {
    const plan = planImport(
      [origin("local", { x: { command: "local" } }), origin("project", { x: { command: "project" } })],
      target(),
      places,
    );

    expect(plan.added).toMatchObject([{ name: "x", origin: "local", server: { command: "local" } }]);
    expect(plan.skipped).toEqual([
      { name: "x", origin: "project", reason: "also defined in local, which wins" },
    ]);
  });

  it("skips invalid names and a remote SSE server, pointing to its /mcp url", () => {
    const plan = planImport(
      [origin("a", { "bad name": { command: "x" }, old: { type: "sse", url: "https://x.test/sse" } })],
      target(),
      places,
    );

    expect(plan.added).toEqual([]);
    expect(plan.skipped.map((skip) => skip.name)).toEqual(["bad name", "old"]);
    expect(plan.skipped[1].reason).toBe(
      "uses the legacy SSE transport, which pi does not support; add it by hand at its streamable HTTP URL, often https://x.test/mcp",
    );
  });

  it("skips a server entry that is not an object", () => {
    const plan = planImport([origin("a", { x: "x" })], target(), places);

    expect(plan.added).toEqual([]);
    expect(plan.skipped).toEqual([{ name: "x", origin: "a", reason: "is not an object" }]);
  });

  it("skips a Codex name pi cannot use next to one it adds", () => {
    const plan = planImport(
      [origin("~/.codex/config.toml", { "a.b": { command: "x" }, ok: { command: "y" } }, codex)],
      target(),
      places,
    );

    expect(plan.added.map((entry) => entry.name)).toEqual(["ok"]);
    expect(plan.skipped).toEqual([
      {
        name: "a.b",
        origin: "~/.codex/config.toml",
        reason: "pi server names use only letters, digits, _ and -",
      },
    ]);
  });

  it("refuses a target file that is not a valid mcp.json", () => {
    expect(planImport([], target("{"), places).error).toMatch(/^mcp\.json: /);
    expect(planImport([], target('{"mcpServers":[]}'), places).error).toMatch(/"mcpServers" object/);
  });

  it("reports an invalid target without quoting it", () => {
    expect(planImport([], target("{\n  secret-token\n}"), places).error).toBe(
      "mcp.json: invalid JSON at line 2, column 3",
    );
    expect(planImport([], target('{"a": secret-token}'), places).error).toBe("mcp.json: invalid JSON");
  });
});

const SSE = "http://localhost:64342/sse";

const STREAM = "http://localhost:64342/stream";

const UNSUPPORTED = "uses the legacy SSE transport, which pi does not support";

describe("a local legacy SSE server", () => {
  const jetbrains = (server: Record<string, unknown> = { url: SSE }) => [
    origin("~/.claude.json", { jetbrains: server }),
  ];

  it("is added at the url that answered as an MCP server", () => {
    const plan = planImport(jetbrains(), target(), places, { [SSE]: STREAM });

    expect(plan.added).toEqual([
      {
        name: "jetbrains",
        origin: "~/.claude.json",
        server: { url: STREAM },
        notes: [`url ${SSE} became ${STREAM}, which answered as an MCP server`],
      },
    ]);
    expect(JSON.parse(plan.text ?? "")).toEqual({ mcpServers: { jetbrains: { url: STREAM } } });
  });

  it("is skipped, naming both urls tried, when nothing answered", () => {
    const plan = planImport(jetbrains(), target(), places, {});

    expect(plan.added).toEqual([]);
    expect(plan.skipped[0].reason).toBe(
      `${UNSUPPORTED}, and nothing answered at http://localhost:64342/mcp or ${STREAM}; start the IDE with its MCP server on and run pinata install again`,
    );
  });

  it("is skipped, pointing to pinata install, when the caller did not probe", () => {
    const plan = planImport(jetbrains(), target(), places);

    expect(plan.added).toEqual([]);
    expect(plan.skipped[0].reason).toBe(
      `${UNSUPPORTED}; run pinata install on your Mac, which finds its streamable HTTP URL (http://localhost:64342/mcp or ${STREAM})`,
    );
  });

  it("is a plain url server when its type says streamable HTTP", () => {
    const plan = planImport(jetbrains({ type: "http", url: SSE }), target(), places);

    expect(plan.added[0].server).toEqual({ type: "http", url: SSE });
  });

  it("keeps a Codex server disabled at its source disabled at the new url", () => {
    const plan = planImport(
      [origin("~/.codex/config.toml", { jetbrains: { url: SSE, enabled: false } }, codex)],
      target(),
      places,
      { [SSE]: STREAM },
    );

    expect(plan.added[0].server).toEqual({ url: STREAM, enabled: false });
  });
});

describe("repair of a local legacy SSE entry", () => {
  const repair = (server: Record<string, unknown>, working: Record<string, string> = { [SSE]: STREAM }) =>
    planImport([], target(JSON.stringify({ mcpServers: { jetbrains: server } })), places, working);

  it("changes only the url of a hand-written entry", () => {
    const plan = repair({ url: SSE, timeout: 5, headers: { X: "y" } });

    expect(plan.repaired).toEqual([{ name: "jetbrains", from: SSE, to: STREAM }]);
    expect(JSON.parse(plan.text ?? "").mcpServers.jetbrains).toEqual({
      url: STREAM,
      timeout: 5,
      headers: { X: "y" },
    });
  });

  it("keeps enabled: false as it is", () => {
    const plan = repair({ url: SSE, enabled: false, timeout: 5 });

    expect(JSON.parse(plan.text ?? "").mcpServers.jetbrains).toEqual({
      url: STREAM,
      enabled: false,
      timeout: 5,
    });
  });

  it("leaves an entry with an explicit streamable HTTP type alone", () => {
    const plan = repair({ type: "http", url: SSE });

    expect(plan.repaired).toBeUndefined();
    expect(plan.text).toBeUndefined();
  });

  it("changes nothing when no url answered", () => {
    const plan = repair({ url: SSE, enabled: false }, {});

    expect(plan.repaired).toBeUndefined();
    expect(plan.text).toBeUndefined();
  });
});

describe("loopback SSE urls", () => {
  it("lists the distinct local /sse urls of the sources and the target", () => {
    const sources = [
      origin("a", {
        one: { url: SSE },
        two: { url: "http://127.0.0.1:1/SSE/" },
        remote: { url: "https://x.test/sse" },
        other: { url: "http://localhost/mcp" },
        typed: { type: "http", url: "http://localhost:9/sse" },
        stdio: { command: "x" },
      }),
    ];
    const text = JSON.stringify({
      mcpServers: { three: { url: "http://[::1]:2/sse" }, again: { url: SSE } },
    });

    expect(loopbackSseUrls(sources, text)).toEqual([SSE, "http://127.0.0.1:1/SSE/", "http://[::1]:2/sse"]);
    expect(loopbackSseUrls(sources, "")).toEqual([SSE, "http://127.0.0.1:1/SSE/"]);
    expect(loopbackSseUrls(sources, "{")).toEqual([]);
  });

  it("names the /mcp and /stream siblings without userinfo, query or hash", () => {
    expect(sseSiblings("http://u:p@localhost:1/a/sse/?t=x#h")).toEqual([
      "http://localhost:1/a/mcp",
      "http://localhost:1/a/stream",
    ]);
    expect(sseSiblings("http://[::1]:5/sse")).toEqual(["http://[::1]:5/mcp", "http://[::1]:5/stream"]);
  });
});

describe("sign-in hint", () => {
  it("flags HTTP servers without an Authorization header", () => {
    expect(needsSignIn({ url: "https://x.test/mcp" })).toBe(true);
    expect(needsSignIn({ url: "https://x.test/mcp", headers: { authorization: "x" } })).toBe(false);
    expect(needsSignIn({ command: "srv" })).toBe(false);
  });

  it("leaves out local servers", () => {
    expect(needsSignIn({ url: STREAM })).toBe(false);
    expect(needsSignIn({ url: "http://127.0.0.1:1/x" })).toBe(false);
    expect(needsSignIn({ url: "http://[::1]:1/" })).toBe(false);
    expect(needsSignIn({ url: "https://localhost.example.com/mcp" })).toBe(true);
  });
});
