import { execFile, execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join, relative, resolve } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { useTempDirs } from "../pi-extensions/test/framework/index.ts";

const ROOT = resolve(import.meta.dirname, "..");
const COMPANY = join(ROOT, "examples", "company");
const MERGE = join(COMPANY, "lib", "merge-config.mjs");
const IMPORT_MCP = join(COMPANY, "lib", "import-mcp.mjs");

const filesUnder = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesUnder(join(dir, entry.name)) : [join(dir, entry.name)],
  );

const scripts = (extension: string) =>
  filesUnder(COMPANY)
    .filter((file) => file.endsWith(extension))
    .map((file) => relative(COMPANY, file));

const temp = useTempDirs();

const scratch = () => temp.make("pinata-example-");

const writeJson = (path: string, value: unknown) => writeFileSync(path, JSON.stringify(value));

const readJson = (path: string) => JSON.parse(readFileSync(path, "utf8"));

const mcpHome = (claude?: unknown, cursor?: unknown) => {
  const home = scratch();

  if (claude !== undefined) {
    writeFileSync(join(home, ".claude.json"), typeof claude === "string" ? claude : JSON.stringify(claude));
  }

  if (cursor !== undefined) {
    mkdirSync(join(home, ".cursor"));

    writeFileSync(
      join(home, ".cursor", "mcp.json"),
      typeof cursor === "string" ? cursor : JSON.stringify(cursor),
    );
  }

  return home;
};

const targetOf = (home: string) => join(home, "agent", "mcp.json");

const importMcp = (home: string, ...sources: string[]) =>
  spawnSync(process.execPath, [IMPORT_MCP, targetOf(home), ...sources], {
    encoding: "utf8",
    env: { ...process.env, HOME: home },
  });

const CLAUDE = { mcpServers: { docs: { type: "http", url: "https://docs.example/mcp" } } };

const CURSOR = { mcpServers: { files: { command: "npx", args: ["files-mcp"] } } };

describe("examples/company", () => {
  it.each(scripts(".sh"))("%s is valid bash", (script) => {
    expect(() => execFileSync("bash", ["-n", join(COMPANY, script)], { stdio: "pipe" })).not.toThrow();
  });

  it.each(scripts(".mjs"))("%s is valid node", (script) => {
    expect(() =>
      execFileSync(process.execPath, ["--check", join(COMPANY, script)], { stdio: "pipe" }),
    ).not.toThrow();
  });

  it("merges the config and the pi settings", () => {
    const dir = scratch();
    const config = join(dir, "config.json");
    const fragment = join(dir, "fragment.json");
    const removed = join(dir, "removed.json");
    const settings = join(dir, "settings.json");
    const defaults = join(dir, "defaults.json");
    const apply = () =>
      execFileSync(process.execPath, [MERGE, "apply", config, fragment, removed, "/repo", "/node"], {
        stdio: "pipe",
      });
    const setDefaults = () =>
      execFileSync(process.execPath, [MERGE, "defaults", settings, defaults], { stdio: "pipe" });

    writeJson(config, {
      keep: 1,
      gone: { inner: true, other: 2 },
      nested: { a: 1 },
      list: [1, 2],
      add: { "pi-x.json": { k: { type: "enum", values: [1] }, old: { type: "json" } } },
    });
    writeJson(fragment, {
      nested: { b: 2 },
      list: [2, 3],
      run: ["{{node}}", "{{repo}}/x.mjs"],
      add: { "pi-x.json": { k: { type: "json" } } },
    });
    writeJson(removed, ["gone.inner", ["add", "pi-x.json", "old"]]);
    writeJson(settings, { theme: "mine" });
    writeJson(defaults, { theme: "company", quietStartup: true });

    apply();

    const merged = {
      keep: 1,
      gone: { other: 2 },
      nested: { a: 1, b: 2 },
      list: [1, 2, 3],
      run: ["/node", "/repo/x.mjs"],
      add: { "pi-x.json": { k: { type: "json" } } },
    };

    expect(readJson(config)).toEqual(merged);

    apply();

    expect(readJson(config)).toEqual(merged);
    expect(existsSync(`${config}.${process.pid}.tmp`)).toBe(false);

    setDefaults();

    expect(readJson(settings)).toEqual({ theme: "mine", quietStartup: true });
  });

  it("checks a config the merge leaves unchanged", () => {
    const dir = scratch();
    const config = join(dir, "config.json");
    const fragment = join(dir, "fragment.json");
    const removed = join(dir, "removed.json");
    const pinata = join(dir, "pinata");

    writeJson(config, { list: [1] });
    writeJson(fragment, { list: [1] });
    writeJson(removed, []);
    writeFileSync(pinata, "#!/bin/sh\necho refused >&2\nexit 1\n");
    chmodSync(pinata, 0o755);

    expect(() =>
      execFileSync(process.execPath, [MERGE, "apply", config, fragment, removed, "/repo", "/node", pinata], {
        stdio: "pipe",
      }),
    ).toThrow(/refused/);
    expect(readFileSync(config, "utf8")).toBe(JSON.stringify({ list: [1] }));
  });

  it.each([
    [[], ["docs", "files"]],
    [["claude"], ["docs"]],
    [["cursor"], ["files"]],
    [
      ["cursor", "claude"],
      ["docs", "files"],
    ],
  ])("imports MCP servers from %j", (sources, names) => {
    const home = mcpHome(CLAUDE, CURSOR);
    const run = importMcp(home, ...sources);

    expect(run.status).toBe(0);
    expect(Object.keys(readJson(targetOf(home)).mcpServers)).toEqual(names);
    expect(readJson(targetOf(home)).mcpServers).toMatchObject({
      ...(names.includes("docs") ? CLAUDE.mcpServers : {}),
      ...(names.includes("files") ? CURSOR.mcpServers : {}),
    });
    expect(statSync(targetOf(home)).mode & 0o777).toBe(0o600);
    expect(run.stdout).toContain(`Imported MCP servers ${names.join(", ")} from`);
  });

  it("refuses an unknown source", () => {
    const home = mcpHome(CLAUDE);
    const run = importMcp(home, "codex");

    expect(run.status).toBe(2);
    expect(run.stderr).toContain("usage: import-mcp.mjs");
    expect(existsSync(targetOf(home))).toBe(false);
  });

  it("never changes a server pi already has and skips names pi counts as one", () => {
    const home = mcpHome(
      {
        mcpServers: {
          kept: { command: "claude-kept" },
          "my-tool": { command: "x" },
          "b-c": { command: "claude" },
        },
      },
      { mcpServers: { "b-c": { command: "cursor" }, b_c: { command: "twin" }, added: { command: "y" } } },
    );
    const existing = { other: true, mcpServers: { kept: { command: "mine" }, my_tool: { command: "mine" } } };

    mkdirSync(join(home, "agent"));

    writeFileSync(targetOf(home), JSON.stringify(existing, null, 4));

    const run = importMcp(home);

    expect(run.status).toBe(0);
    expect(readJson(targetOf(home))).toEqual({
      other: true,
      mcpServers: {
        ...existing.mcpServers,
        "b-c": { command: "claude" },
        added: { command: "y" },
      },
    });
    expect(readFileSync(targetOf(home), "utf8")).toContain('\n    "other": true');
    expect(run.stdout).toContain(
      "b-c from ~/.cursor/mcp.json: also defined in ~/.claude.json (user scope), which wins",
    );
    expect(run.stdout).toContain(
      'b_c from ~/.cursor/mcp.json: pi treats it as the same server as "b-c", imported above',
    );
    expect(run.stdout).not.toContain("Skipped MCP server kept");
  });

  it("leaves the target byte-identical when there is nothing to add", () => {
    const home = mcpHome(CLAUDE, CURSOR);
    const text = `{"mcpServers":{"docs":{"command":"mine"},"files":{"command":"mine"}},"x":1}`;

    mkdirSync(join(home, "agent"));

    writeFileSync(targetOf(home), text);

    const run = importMcp(home);

    expect(run.status).toBe(0);
    expect(run.stdout).toBe("");
    expect(readFileSync(targetOf(home), "utf8")).toBe(text);
  });

  it("does nothing when no source file exists", () => {
    const home = mcpHome();
    const run = importMcp(home);

    expect(run.status).toBe(0);
    expect(`${run.stdout}${run.stderr}`).toBe("");
    expect(existsSync(targetOf(home))).toBe(false);
  });

  it("reports a malformed source without quoting it and still imports the others", () => {
    const home = mcpHome('{"mcpServers": {"x": "secret-value"', CURSOR);
    const run = importMcp(home);

    expect(run.status).toBe(0);
    expect(run.stderr).toMatch(
      /cannot read ~\/\.claude\.json: invalid JSON[^;]*; its MCP servers were not imported/,
    );
    expect(run.stderr).not.toContain("secret-value");
    expect(readJson(targetOf(home)).mcpServers).toEqual(CURSOR.mcpServers);
  });

  it("skips a source that is or lies in a symbolic link and imports the other", () => {
    const linkedFile = mcpHome(undefined, CURSOR);
    const linkedFolder = mcpHome(CLAUDE);
    const elsewhere = scratch();

    writeJson(join(elsewhere, "claude.json"), CLAUDE);

    symlinkSync(join(elsewhere, "claude.json"), join(linkedFile, ".claude.json"));

    mkdirSync(join(elsewhere, "cursor"));

    writeJson(join(elsewhere, "cursor", "mcp.json"), CURSOR);

    symlinkSync(join(elsewhere, "cursor"), join(linkedFolder, ".cursor"));

    const fileRun = importMcp(linkedFile);
    const folderRun = importMcp(linkedFolder);

    expect(fileRun.status).toBe(0);
    expect(fileRun.stderr).toContain("~/.claude.json is a symbolic link");
    expect(readJson(targetOf(linkedFile)).mcpServers).toEqual(CURSOR.mcpServers);
    expect(folderRun.status).toBe(0);
    expect(folderRun.stderr).toContain("~/.cursor is a symbolic link");
    expect(readJson(targetOf(linkedFolder)).mcpServers).toEqual(CLAUDE.mcpServers);
  });

  it("skips a server whose url does not parse and imports the rest", () => {
    const home = mcpHome(
      { mcpServers: { ...CLAUDE.mcpServers, broken: { type: "sse", url: "not a url" } } },
      CURSOR,
    );
    const run = importMcp(home);

    expect(run.status).toBe(0);
    expect(run.stdout).toContain(
      "Skipped MCP server broken from ~/.claude.json (user scope): has a url that is not a valid URL",
    );
    expect(readJson(targetOf(home)).mcpServers).toEqual({ ...CLAUDE.mcpServers, ...CURSOR.mcpServers });
  });

  it("leaves no draft behind when the target cannot be written", () => {
    const home = mcpHome(CLAUDE);
    const agent = join(home, "agent");

    mkdirSync(agent);

    writeFileSync(targetOf(home), "{}");

    chmodSync(agent, 0o500);

    const run = importMcp(home);

    chmodSync(agent, 0o700);

    expect(run.status).toBe(0);
    expect(run.stderr).toContain("no MCP servers imported");
    expect(readdirSync(agent)).toEqual(["mcp.json"]);
    expect(readFileSync(targetOf(home), "utf8")).toBe("{}");
  });

  it("leaves a malformed target alone and does not fail the install", () => {
    const home = mcpHome(CLAUDE);

    mkdirSync(join(home, "agent"));

    writeFileSync(targetOf(home), "{oops");

    const run = importMcp(home);

    expect(run.status).toBe(0);
    expect(run.stderr).toContain("~/agent/mcp.json: invalid JSON");
    expect(run.stderr).toContain("no MCP servers imported");
    expect(readFileSync(targetOf(home), "utf8")).toBe("{oops");
  });

  it("imports a local legacy SSE server at the sibling url that answers as an MCP server", async () => {
    const server = createServer((request, response) => {
      request.resume();

      request.on("end", () => {
        if (request.url !== "/stream") {
          response.writeHead(404).end();

          return;
        }

        response.writeHead(200, { "Content-Type": "application/json" });

        response.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            result: { protocolVersion: "2025-03-26", serverInfo: {} },
          }),
        );
      });
    });

    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));

    const { port } = server.address() as AddressInfo;
    const home = mcpHome({
      mcpServers: {
        ide: { type: "sse", url: `http://127.0.0.1:${port}/sse` },
        far: { url: "https://far.example/sse" },
      },
    });

    try {
      const run = await promisify(execFile)(process.execPath, [IMPORT_MCP, targetOf(home)], {
        encoding: "utf8",
        env: { ...process.env, HOME: home },
      });

      expect(readJson(targetOf(home)).mcpServers).toEqual({
        ide: { url: `http://127.0.0.1:${port}/stream` },
      });
      expect(run.stdout).toContain("far from ~/.claude.json (user scope): uses the legacy SSE transport");
    } finally {
      server.close();
    }
  });

  it.each([
    ["goes on when the extensions are already gone", "No matching package found for npm:@zharskiy/pinata", 0],
    ["stops on any other failure of pi remove", "EACCES: permission denied", 1],
  ])("uninstall %s", (_case, message, status) => {
    const home = scratch();
    const stubs = join(home, "stubs");
    const stub = (path: string, body: string) => {
      writeFileSync(path, `#!/bin/sh\n${body}\n`);
      chmodSync(path, 0o755);
    };

    [stubs, join(home, "bin")].forEach((dir) => {
      mkdirSync(dir);
    });
    stub(join(stubs, "npm"), `echo "${home}"`);
    stub(join(home, "bin", "pi"), `echo "${message}"\nexit 1`);

    const run = spawnSync("bash", [join(COMPANY, "uninstall.sh")], {
      encoding: "utf8",
      env: { HOME: home, PATH: `${stubs}:/usr/bin:/bin`, PI_CODING_AGENT_DIR: join(home, "agent") },
    });

    expect(run.status).toBe(status);
    expect(run.stdout.includes("pi stays")).toBe(status === 0);
  });

  it("reports the extensions pi has installed against the manifest", () => {
    const dir = scratch();
    const upstream = join(dir, "upstream");
    const clone = join(dir, "clone");
    const agentDir = join(dir, "agent");
    const manifest = readJson(join(COMPANY, "versions.json"));
    const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, stdio: "pipe" });
    const check = (extensions: string) => {
      writeJson(join(agentDir, "settings.json"), {
        packages: ["npm:other@1.0.0", { source: `npm:@zharskiy/pinata@${extensions}` }],
      });

      return JSON.parse(
        execFileSync(process.execPath, [join(clone, "check-update.mjs")], {
          encoding: "utf8",
          env: {
            ...process.env,
            PINATA_VERSION: manifest.pinata,
            PINATA_PI_VERSION: manifest.pi,
            PI_CODING_AGENT_DIR: agentDir,
          },
        }),
      );
    };

    mkdirSync(upstream);

    mkdirSync(agentDir);

    ["check-update.mjs", "versions.json", "CHANGELOG.md"].forEach((file) => {
      cpSync(join(COMPANY, file), join(upstream, file));
    });

    git(upstream, "init", "-q");

    git(upstream, "add", ".");

    git(upstream, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "kit");

    git(dir, "clone", "-q", upstream, clone);

    expect(check(manifest.extensions)).toMatchObject({ status: "current" });
    expect(check("0.0.1")).toMatchObject({
      status: "available",
      message: expect.stringContaining(`- extensions 0.0.1 → ${manifest.extensions}`),
    });
  });
});
