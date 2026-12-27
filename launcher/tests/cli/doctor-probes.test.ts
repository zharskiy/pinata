import { describe, expect, it } from "vitest";
import { checkMcp, checkMcpAuthSweep, sweepCredentials } from "../../cli/commands/doctor-probes.ts";
import type { ExecIo, ExecSpec } from "../../engine/index.ts";
import { runningContainer, tempDir } from "../provision/fixtures.ts";
import { createFakeBackend } from "../support/fake-backend.ts";

const targetWith = async (exec: (spec: ExecSpec, io: ExecIo) => Promise<number>) => {
  const fake = createFakeBackend({ guestAgentDir: tempDir("doctor-probes") });
  const containerId = await runningContainer(fake.backend);

  fake.backend.exec = exec;

  return { backend: fake.backend, containerId, workdir: "/" };
};

describe("checkMcpAuthSweep", () => {
  it("fails with the reason when mcp-auth.json cannot be read", async () => {
    const refused = await targetWith(() => Promise.reject(new Error("engine gone")));
    const exited = await targetWith(() => Promise.resolve(2));

    expect(await checkMcpAuthSweep(refused)).toMatchObject({
      status: "fail",
      detail: "mcp-auth.json: could not read it from the sandbox volume: engine gone",
    });
    expect(await checkMcpAuthSweep(exited)).toMatchObject({
      status: "fail",
      detail: "mcp-auth.json: could not read it from the sandbox volume (exit 2)",
    });
  });
});

const server = (name: string, state: string, more: Record<string, unknown> = {}) => ({
  name,
  scope: "global",
  source: "/home/pi/.pi/agent/mcp.json",
  enabled: state !== "disabled",
  exposure: "direct",
  transport: `stdio ${name}`,
  state,
  tools: [],
  ...more,
});

const mcpList = (servers: unknown[], errors: string[] = []) => JSON.stringify({ servers, errors }, null, 2);

const listing = (stdout: string, code: number) =>
  targetWith(async (_spec, io) => {
    io.stdout.write(`${stdout}\n`);

    return code;
  });

describe("checkMcp", () => {
  it("counts the servers pi mcp list reports connected, whatever their names, and not the disabled ones", async () => {
    const target = await listing(
      mcpList([
        server("docs", "connected", { tools: ["search", "fetch", "list"] }),
        server("my server.v2", "connected", { tools: ["lookup"], scope: "project" }),
        server("team/notes", "connected"),
        server("drafts", "disabled"),
      ]),
      0,
    );

    expect(await checkMcp(target)).toMatchObject({
      status: "ok",
      brief: "3 MCP servers connect from the sandbox",
    });
  });

  it.each([
    [
      "the first enabled server that did not connect, with the last line of its error",
      mcpList([
        server("docs", "connected"),
        server("off", "disabled"),
        server("notes", "failed", { error: "spawn notes ENOENT\nnotes: command not found" }),
        server("drafts", "needs-auth"),
      ]),
      1,
      "pi mcp list exited 1: notes: failed: notes: command not found",
    ],
    [
      "a server waiting for sign-in, which has no error",
      mcpList([server("drafts", "needs-auth")]),
      1,
      "pi mcp list exited 1: drafts: needs-auth",
    ],
    [
      "the last config error when every server connected",
      mcpList(
        [server("docs", "connected")],
        ["mcp.json: servers.a is not an object", "mcp.json: servers.b has no command"],
      ),
      1,
      "pi mcp list exited 1: mcp.json: servers.b has no command",
    ],
    [
      "output that is not the server list, even on exit 0",
      "No MCP servers configured.",
      0,
      "pi mcp list --json did not print a server list",
    ],
  ])("fails naming %s", async (_case, stdout, code, detail) => {
    expect(await checkMcp(await listing(stdout, code))).toMatchObject({ status: "fail", detail });
  });
});

describe("sweepCredentials", () => {
  const TOKEN = "a".repeat(64);

  const envOf = (text: string) =>
    targetWith(async (spec, io) => {
      if (spec.command[0] !== "env") {
        return 1;
      }

      io.stdout.write(text);

      return 0;
    });

  it("fails on any variable that holds the proxy token, whatever its name", async () => {
    const target = await envOf(`TERM=xterm\nHTTPS_PROXY=http://pinata:${TOKEN}@pinata-proxy:3128\n`);

    expect(await sweepCredentials(target, TOKEN)).toMatchObject({
      status: "fail",
      reasons: expect.arrayContaining([
        "environment variable HTTPS_PROXY holds the proxy token, which belongs to the proxy, never to the sandbox",
      ]),
    });
  });

  it("passes an environment whose proxy URL carries no token", async () => {
    const target = await envOf("TERM=xterm\nHTTPS_PROXY=http://pinata-proxy:3128\n");

    expect(await sweepCredentials(target, TOKEN)).toMatchObject({ status: "ok" });
  });

  const GIT_REWRITE = {
    GIT_CONFIG_COUNT: "2",
    GIT_CONFIG_KEY_0: "url.https://git.example.internal/.insteadOf",
    GIT_CONFIG_VALUE_0: "git@git.example.internal:",
    GIT_CONFIG_KEY_1: "url.https://git.example.internal/.insteadOf",
    GIT_CONFIG_VALUE_1: "ssh://git@git.example.internal/",
  };

  const envText = (env: Record<string, string>) =>
    Object.entries(env)
      .map(([name, value]) => `${name}=${value}\n`)
      .join("");

  it("passes the env.set values of the config and names the secret-looking ones it did not check", async () => {
    const target = await envOf(`TERM=xterm\n${envText(GIT_REWRITE)}`);

    expect(await sweepCredentials(target, TOKEN, GIT_REWRITE)).toEqual({
      status: "ok",
      detail:
        "no credential in the environment, auth.json or mcp.json; env.set values not checked: GIT_CONFIG_KEY_0, GIT_CONFIG_KEY_1",
      brief: "env.set values not checked: GIT_CONFIG_KEY_0, GIT_CONFIG_KEY_1",
    });
  });

  it("fails an env.set name whose value inside differs from the config", async () => {
    const target = await envOf(envText({ ...GIT_REWRITE, GIT_CONFIG_KEY_0: "real-secret-value-1234567890" }));

    expect(await sweepCredentials(target, TOKEN, GIT_REWRITE)).toMatchObject({
      status: "fail",
      reasons: ["environment variable GIT_CONFIG_KEY_0 holds a value other than the placeholder"],
    });
  });

  it("fails a secret-named variable that env.set does not set", async () => {
    const target = await envOf(`${envText(GIT_REWRITE)}GATEWAY_API_KEY=real-secret-value-1234567890\n`);

    expect(await sweepCredentials(target, TOKEN, GIT_REWRITE)).toMatchObject({
      status: "fail",
      reasons: ["environment variable GATEWAY_API_KEY holds a value other than the placeholder"],
    });
  });
});
