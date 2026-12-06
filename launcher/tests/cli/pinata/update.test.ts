import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { exists, writeJson } from "../../support/temp-dir.ts";
import { fakeInput, fakeOutput } from "../prompt/fake-tty.ts";
import { createPinata } from "./support.ts";

type Pinata = Awaited<ReturnType<typeof createPinata>>;

const writeConfig = async (pinata: Pinata, config: object) => {
  await mkdir(dirname(pinata.harness.userConfigFile), { recursive: true });

  await writeFile(pinata.harness.userConfigFile, JSON.stringify(config));
};

const withConfig = async (config: object, options: Parameters<typeof createPinata>[0] = {}) => {
  const pinata = await createPinata({ global: true, ...options });

  await writeConfig(pinata, config);

  return pinata;
};

const withCommand = (argv: string[], options: Parameters<typeof createPinata>[0] = {}) =>
  withConfig({ update: { command: argv } }, options);

describe("pinata update", () => {
  it("installs the package with npm, then passes on the exit code of the new pinata install", async () => {
    const pinata = await createPinata({
      global: true,
      answer: (call) => (call.file === process.execPath ? { code: 3 } : undefined),
    });
    const bin = join(pinata.packageDir, "launcher", "bin", "pinata.js");

    expect(await pinata.run("update")).toBe(3);
    expect(pinata.lines().slice(-2)).toEqual([
      "npm install -g --legacy-peer-deps @zharskiy/pinata@latest",
      `${process.execPath} ${bin} install --yes --no-mcp-import`,
    ]);
    expect(
      pinata.harness.calls
        .slice(-2)
        .map((call) => ({ interactive: call.interactive, env: call.options.env })),
    ).toEqual([
      { interactive: false, env: undefined },
      { interactive: true, env: undefined },
    ]);
    expect(pinata.harness.stdout()).toBe("ok Updated pinata\n");
  });

  it("never asks about or imports MCP servers, and has the new install skip them too", async () => {
    const pinata = await createPinata({ global: true });
    const output = fakeOutput(100, 40);

    pinata.harness.deps.terminal = { ...pinata.harness.deps.terminal, stdin: fakeInput(), stderr: output };

    await writeJson(join(pinata.home, ".claude.json"), { mcpServers: { github: { command: "gh" } } });

    expect(await pinata.run("update")).toBe(0);
    expect(output.text()).toBe("");
    expect(await exists(join(pinata.harness.hostAgentDir, "mcp.json"))).toBe(false);
    expect(pinata.lines().at(-1)).toMatch(/ install --yes --no-mcp-import$/);
  });

  it("shows npm's output when it fails and does not run the new install", async () => {
    const pinata = await createPinata({
      global: true,
      answer: (call) =>
        call.file === "npm" && call.args[0] === "install"
          ? { code: 1, stderr: "npm error code E404\n" }
          : undefined,
    });

    expect(await pinata.run("update")).toBe(1);
    expect(pinata.harness.stderr()).toBe(
      [
        "x Could not update pinata",
        "  npm error code E404",
        "pinata: npm install -g --legacy-peer-deps @zharskiy/pinata@latest exited with code 1",
        "",
      ].join("\n"),
    );
    expect(pinata.harness.calls.filter((call) => call.file === process.execPath)).toEqual([]);
  });

  it("refuses in a checkout", async () => {
    const pinata = await createPinata();

    expect(await pinata.run("update")).toBe(1);
    expect(pinata.harness.stderr()).toContain("pinata: this is a checkout: git pull, then pinata install");
    expect(pinata.lines()).toEqual([]);
  });

  it("runs update.command in the home folder instead of npm and returns its exit code", async () => {
    const pinata = await withCommand(["/opt/company/update", "--now"], {
      answer: (call) => (call.file === "/opt/company/update" ? { code: 4 } : undefined),
    });

    expect(await pinata.run("update")).toBe(4);
    expect(pinata.lines().slice(-1)).toEqual(["/opt/company/update --now"]);
    expect(pinata.lines().filter((line) => line.startsWith("npm install"))).toEqual([]);
    expect(pinata.harness.calls.at(-1)?.interactive).toBe(true);
    expect(pinata.harness.calls.at(-1)?.options.cwd).toBe(pinata.home);
  });

  it("tells the pinata install that update.command runs to skip the MCP import", async () => {
    const pinata = await withCommand(["/opt/company/update"]);

    expect(await pinata.run("update")).toBe(0);
    expect(pinata.harness.calls.at(-1)?.options.env).toEqual({ PINATA_NO_MCP_IMPORT: "1" });
  });

  it("still takes the npm path with a broken config that has no update.command", async () => {
    const pinata = await withConfig(
      { workspaceRoot: 1 },
      { answer: (call) => (call.file === process.execPath ? { code: 3 } : undefined) },
    );

    expect(await pinata.run("update")).toBe(3);
    expect(pinata.lines().filter((line) => line.startsWith("npm install"))).toHaveLength(1);
  });

  it("refuses a broken config with an update.command before it runs anything", async () => {
    const pinata = await withConfig({ workspaceRoot: 1, update: { command: ["/opt/company/update"] } });

    expect(await pinata.run("update")).toBe(1);
    expect(pinata.lines()).not.toContain("/opt/company/update");
    expect(pinata.lines().filter((line) => line.startsWith("npm install"))).toEqual([]);
  });

  it("refuses update.command while a sandbox runs", async () => {
    const pinata = await withCommand(["/opt/company/update"]);

    pinata.busy();

    expect(await pinata.run("update")).toBe(1);
    expect(pinata.lines()).not.toContain("/opt/company/update");
  });

  it("refuses an update.command inside a folder a sandbox can write", async () => {
    const pinata = await createPinata({ global: true });
    const work = join(pinata.harness.root, "work");
    const script = join(work, "update.sh");

    await writeConfig(pinata, { workspaceRoot: work, update: { command: [script] } });

    expect(await pinata.run("update")).toBe(1);
    expect(pinata.harness.stderr()).toContain("update.command: ");
    expect(pinata.lines()).not.toContain(script);
  });
});
