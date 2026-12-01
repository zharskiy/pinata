import { describe, expect, it } from "vitest";
import type { DeriveInput } from "../../hostpi/index.ts";
import { deriveSandboxPi } from "../../hostpi/index.ts";
import { isPlaceholder } from "../../shared/index.ts";
import { AGENT_DIR, hostAuth, hostModels, providerHosts } from "./fixtures.ts";

const SALT = "d".repeat(64);

const derive = (servers: Record<string, unknown>, hostMcp?: string[]) =>
  deriveSandboxPi({
    files: { agentDir: AGENT_DIR, auth: hostAuth(), models: hostModels(), mcp: { mcpServers: servers } },
    providerHosts: providerHosts(),
    manual: [],
    salt: SALT,
    env: {},
    derive: { enabled: true },
    ...(hostMcp === undefined ? {} : { hostMcp }),
  } satisfies DeriveInput);

const urlOf = (result: ReturnType<typeof derive>, name: string) =>
  (result.files["mcp.json"].mcpServers as Record<string, { url?: string }>)[name]?.url;

const NOT_LOCAL = (name: string) =>
  `mcp ${name}: egress.hostMcp names it, but its url is not plain http on localhost, 127.0.0.1 or [::1], so egress.hostMcp does not apply to it`;

describe("deriveSandboxPi with egress.hostMcp", () => {
  it("leaves a local server unreachable and unrouted when no name is opted in", () => {
    const result = derive({ jetbrains: { url: "http://localhost:64342/stream" } });

    expect(urlOf(result, "jetbrains")).toBe("http://localhost:64342/stream");
    expect(result.hostMcp).toEqual([]);
    expect(result.notices).toContain(
      "mcp jetbrains: localhost is a host-local or plain-http endpoint, not reachable from the sandbox",
    );
  });

  it("rewrites an opted server to its sandbox name and publishes a route to its host and port", () => {
    const result = derive({ jetbrains: { url: "http://localhost:64342/stream?x=1" } }, ["jetbrains"]);

    expect(urlOf(result, "jetbrains")).toBe("http://jetbrains.mcp.pinata.internal/stream?x=1");
    expect(result.hostMcp).toEqual([
      {
        name: "jetbrains",
        host: "jetbrains.mcp.pinata.internal",
        path: "/stream",
        target: { host: "localhost", port: 64342 },
      },
    ]);
    expect(result.notices.filter((notice) => notice.startsWith("mcp jetbrains"))).toEqual([]);
    expect(
      result.hosts.filter((host) => host.includes("localhost") || host.includes("pinata.internal")),
    ).toEqual([]);
    expect(result.rules.filter((rule) => rule.id.startsWith("derived:mcp:jetbrains"))).toEqual([]);
  });

  it("keeps the brackets of an IPv6 target and defaults the port to 80", () => {
    const result = derive({ six: { url: "http://[::1]:7/s" }, four: { url: "http://127.0.0.1/x" } }, [
      "six",
      "four",
    ]);

    expect(result.hostMcp.map((route) => route.target)).toEqual([
      { host: "[::1]", port: 7 },
      { host: "127.0.0.1", port: 80 },
    ]);
    expect(urlOf(result, "four")).toBe("http://four.mcp.pinata.internal/x");
  });

  it("lowercases the sandbox name", () => {
    const result = derive({ JetBrains: { url: "http://localhost:1/stream" } }, ["JetBrains"]);

    expect(result.hostMcp[0]).toMatchObject({ name: "JetBrains", host: "jetbrains.mcp.pinata.internal" });
    expect(urlOf(result, "JetBrains")).toBe("http://jetbrains.mcp.pinata.internal/stream");
  });

  it.each([
    ["https on loopback", "https://localhost:1/mcp"],
    ["a remote host", "http://intranet.example/mcp"],
    ["a loopback alias", "http://127.0.0.2:1/mcp"],
    ["a name under localhost", "http://ide.localhost:1/mcp"],
    ["user info", "http://user:pass@localhost:1/mcp"],
  ])("does not route %s", (_label, url) => {
    const result = derive({ named: { url } }, ["named"]);

    expect(result.hostMcp).toEqual([]);
    expect(result.notices).toContain(NOT_LOCAL("named"));
    expect(urlOf(result, "named")).not.toContain("mcp.pinata.internal");
  });

  it("does not route a disabled server", () => {
    const result = derive({ off: { url: "http://localhost:1/mcp", enabled: false } }, ["off"]);

    expect(result.hostMcp).toEqual([]);
    expect(result.notices).toContain("mcp off: egress.hostMcp names it, but it is disabled");
  });

  it("does not route a stdio server or a server with a credential in its query", () => {
    const result = derive(
      { stdio: { command: "ide-mcp" }, query: { url: "http://localhost:1/mcp?token=abc" } },
      ["stdio", "query"],
    );

    expect(result.hostMcp).toEqual([]);
    expect(result.notices).toContain(NOT_LOCAL("stdio"));
    expect(result.files["mcp.json"].mcpServers).not.toHaveProperty("query");
  });

  it("names a missing server and a case collision", () => {
    const result = derive({ ide: { url: "http://localhost:1/a" }, IDE: { url: "http://localhost:2/b" } }, [
      "ide",
      "IDE",
      "gone",
      "ide",
    ]);

    expect(result.notices).toContain(
      `mcp gone: egress.hostMcp names it, but ${AGENT_DIR}/mcp.json has no such server`,
    );
    expect(result.notices).toContain(
      'mcp IDE: egress.hostMcp names it and "ide", which share the sandbox name ide.mcp.pinata.internal; only "ide" is reached',
    );
    expect(result.hostMcp).toEqual([
      { name: "ide", host: "ide.mcp.pinata.internal", path: "/a", target: { host: "localhost", port: 1 } },
    ]);
    expect(urlOf(result, "IDE")).toBe("http://localhost:2/b");
  });

  it("keeps a credential header a placeholder with no rule and says it is not supported", () => {
    const result = derive(
      {
        ide: {
          url: "http://localhost:1/mcp",
          headers: { Authorization: "Bearer sk-live-abcdef0123456789abcdef", "X-Plain": "yes" },
        },
      },
      ["ide"],
    );
    const server = (
      result.files["mcp.json"].mcpServers as Record<string, { headers: Record<string, string> }>
    ).ide;

    expect(isPlaceholder(server?.headers.Authorization.replace(/^Bearer /, "") ?? "")).toBe(true);
    expect(result.rules.filter((rule) => rule.id.startsWith("derived:mcp:ide"))).toEqual([]);
    expect(result.hostMcp).toHaveLength(1);
    expect(result.notices).toContain(
      "mcp ide: header Authorization carries a credential, which egress.hostMcp does not support; the sandbox sends a placeholder instead, so the server may refuse it",
    );
  });

  it("names an environment variable header of a routed server that became a placeholder", () => {
    const result = derive({ ide: { url: "http://localhost:1/mcp", headers: { "X-Token": "$IDE_TOKEN" } } }, [
      "ide",
    ]);

    expect(result.notices).toContain(
      "mcp ide: header X-Token carries a credential, which egress.hostMcp does not support; the sandbox sends a placeholder instead, so the server may refuse it",
    );
  });

  it("prints nothing about headers that reach a routed server as written", () => {
    const result = derive({ ide: { url: "http://localhost:1/mcp", headers: { "X-Plain": "yes" } } }, ["ide"]);

    expect(result.notices.filter((notice) => notice.includes("header"))).toEqual([]);
  });
});
