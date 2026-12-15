import { lstat, mkdir, readFile, readlink, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { shimScript } from "../../../cli/pinata/shim.ts";
import type { VmDesired, VmInspect } from "../../../vm/index.ts";
import { exists } from "../../support/temp-dir.ts";
import { fakeInput, fakeOutput, KEY } from "../prompt/fake-tty.ts";
import { createPinata, writePackages } from "./support.ts";

const BLOCK = (home: string) =>
  `# pinata begin\nexport PATH='${home}/.local/bin':"$PATH"\nexport GIT_OPTIONAL_LOCKS=0\n# pinata end\n`;

const BROKEN = ["# pinata begin\n", `${"# pinata begin\nx\n# pinata end\n".repeat(2)}`];

const RUNNING: VmInspect = { state: "running", size: { cpus: 4, memoryGiB: 8, diskGiB: 60 }, shares: [] };

describe("pinata install", () => {
  it("prints one line per step and a closing block, and a rerun says only that nothing changed", async () => {
    const pinata = await createPinata({ vm: { inspect: async () => RUNNING } });

    expect(await pinata.run("install")).toBe(0);

    const printed = pinata.harness.stdout().length;

    expect(await pinata.run("install")).toBe(0);
    expect(pinata.harness.stdout()).toBe(
      [
        "ok Made pi start in the sandbox (~/.local/bin/pi)",
        "ok Linked pinata to this checkout (~/.local/bin/pinata)",
        "ok Added ~/.local/bin to PATH and GIT_OPTIONAL_LOCKS=0 to ~/.zshrc",
        "ok Added pinata's git settings to ~/.gitconfig",
        "",
        "Pinata is installed.",
        "  Start:     open a new terminal, then cd <your repo> && pi",
        `  Settings:  ${pinata.harness.userConfigFile}`,
        "  Check:     pinata doctor",
        "Pinata is already installed. Nothing changed.",
        "",
      ].join("\n"),
    );
    expect(pinata.harness.stdout().slice(printed)).toBe("Pinata is already installed. Nothing changed.\n");
    expect(pinata.harness.stderr()).toBe("");
  });

  it("installs colima quietly, and shows brew's output when it fails", async () => {
    const pinata = await createPinata({
      answer: (call) =>
        call.file === "colima"
          ? { code: 127 }
          : call.file === "brew" && call.args[0] === "install"
            ? {
                code: 1,
                stdout: `${Array.from({ length: 30 }, (_, line) => `line ${line}`).join("\n")}\n`,
                stderr: "Error: no network\n",
              }
            : undefined,
    });

    expect(await pinata.run("install")).toBe(1);
    expect(pinata.harness.calls.filter((call) => call.interactive)).toEqual([]);
    expect(pinata.harness.stdout()).toBe("");
    expect(pinata.harness.stderr()).toBe(
      [
        "x Could not install colima",
        ...Array.from({ length: 19 }, (_, line) => `  line ${line + 11}`),
        "  Error: no network",
        "pinata: brew install colima exited with code 1",
        "",
      ].join("\n"),
    );
    expect(await exists(pinata.shim)).toBe(false);
  });

  it("installs colima with brew when it is missing, with a pending line on a terminal, then reads its version", async () => {
    const installed = { done: false };
    const pinata = await createPinata({
      vm: { inspect: async () => RUNNING },
      answer: (call) => {
        if (call.file === "brew" && call.args[0] === "install") {
          installed.done = true;

          return {};
        }

        return call.file === "colima" && call.args[0] === "version" && !installed.done
          ? { code: 127 }
          : undefined;
      },
    });

    Object.assign(pinata.harness.deps.stdout, { isTTY: true, columns: 120 });

    expect(await pinata.run("install")).toBe(0);
    expect(pinata.lines().filter((line) => /^(colima|brew install)/.test(line))).toEqual([
      "colima version",
      "brew install colima",
      "colima version",
    ]);
    expect(pinata.harness.stdout()).toContain("Installing colima");
    expect(pinata.harness.stdout()).toContain("Installed colima\n");
  });

  it("leaves a docker CLI that is already on PATH alone", async () => {
    const pinata = await createPinata({ vm: { inspect: async () => RUNNING } });

    expect(await pinata.run("install")).toBe(0);
    expect(pinata.lines().filter((line) => /^(colima|docker|brew)/.test(line))).toEqual([
      "colima version",
      "docker --version",
    ]);
    expect(pinata.harness.stdout()).not.toContain("docker CLI");
  });

  it("installs the docker CLI formula with brew when docker is missing, with a pending line on a terminal", async () => {
    const pinata = await createPinata({
      vm: { inspect: async () => RUNNING },
      answer: (call) =>
        call.file === "docker"
          ? { code: 127 }
          : call.file === "brew" && call.args[0] === "install"
            ? {}
            : undefined,
    });

    Object.assign(pinata.harness.deps.stdout, { isTTY: true, columns: 120 });

    expect(await pinata.run("install")).toBe(0);
    expect(pinata.lines().filter((line) => /^(colima|docker|brew)/.test(line))).toEqual([
      "colima version",
      "docker --version",
      "brew install --formula docker",
    ]);
    expect(pinata.harness.stdout()).toContain("Installing the docker CLI for colima");
    expect(pinata.harness.stdout()).toContain("Installed the docker CLI for colima\n");
  });

  it("shows brew's output and stops when installing the docker CLI fails", async () => {
    const pinata = await createPinata({
      answer: (call) =>
        call.file === "docker"
          ? { code: 127 }
          : call.file === "brew" && call.args[0] === "install"
            ? { code: 1, stderr: "Error: no network\n" }
            : undefined,
    });

    expect(await pinata.run("install")).toBe(1);
    expect(pinata.harness.stdout()).toBe("");
    expect(pinata.harness.stderr()).toBe(
      [
        "x Could not install the docker CLI for colima",
        "  Error: no network",
        "pinata: brew install --formula docker exited with code 1",
        "",
      ].join("\n"),
    );
    expect(await exists(pinata.shim)).toBe(false);
  });

  it("names the missing Homebrew when docker is missing", async () => {
    const pinata = await createPinata({
      answer: (call) => (call.file === "docker" ? { code: 127 } : undefined),
    });

    expect(await pinata.run("install")).toBe(1);
    expect(pinata.harness.stderr()).toBe(
      ["x Could not install the docker CLI for colima", "pinata: brew: command not found", ""].join("\n"),
    );
    expect(await exists(pinata.shim)).toBe(false);
  });

  it.each([
    ["colima version 0.8.4", "colima 0.8.4 is older than 0.9.0, run brew upgrade colima"],
    ["colima version v0.8.4", "colima 0.8.4 is older than 0.9.0, run brew upgrade colima"],
    ["something else", "colima unknown is older than 0.9.0, run brew upgrade colima"],
  ])("refuses a colima that prints %j", async (version, message) => {
    const pinata = await createPinata({
      answer: (call) =>
        call.file === "colima" && call.args[0] === "version" ? { stdout: `${version}\n` } : undefined,
    });

    expect(await pinata.run("install")).toBe(1);
    expect(pinata.harness.stderr()).toBe(`pinata: ${message}\n`);
    expect(await exists(pinata.shim)).toBe(false);
  });

  it.each([
    [false, "pi-dev.js", "alias ll=\xff\n"],
    [true, "pi.js", "alias ll=\xff"],
  ])(
    "installs (global: %s) without touching pi's packages, a rerun changes nothing, and uninstall restores the rc file's bytes",
    async (global, bin, rc) => {
      const pinata = await createPinata({ global });
      const zshrc = join(pinata.home, ".zshrc");
      const settings = join(pinata.harness.hostAgentDir, "settings.json");

      await writeFile(zshrc, rc, "latin1");

      await writePackages(pinata.harness.hostAgentDir, ["npm:other"]);

      expect(await pinata.run("install")).toBe(0);
      expect(pinata.lines().filter((line) => / (install|remove) npm:/.test(line))).toEqual([]);
      expect(await pinata.packages()).toEqual(["npm:other"]);
      expect(await readFile(pinata.shim, "utf8")).toBe(
        shimScript(join(pinata.packageDir, "launcher", "bin", bin)),
      );
      expect((await lstat(pinata.shim)).mode & 0o111).not.toBe(0);
      expect(await readFile(zshrc, "latin1")).toBe(`${rc}\n${BLOCK(pinata.home)}`);

      const before = { calls: pinata.lines().length, shim: (await lstat(pinata.shim)).ino };
      const files = await Promise.all([zshrc, settings].map((file) => readFile(file, "latin1")));

      expect(await pinata.run("install")).toBe(0);
      expect(
        pinata
          .lines()
          .slice(before.calls)
          .filter((line) => / (install|remove) /.test(line)),
      ).toEqual([]);
      expect((await lstat(pinata.shim)).ino).toBe(before.shim);
      expect(await Promise.all([zshrc, settings].map((file) => readFile(file, "latin1")))).toEqual(files);

      await writeFile(join(pinata.harness.stateDir, "salt"), "salt");

      expect(await pinata.run("uninstall")).toBe(0);
      expect(await readFile(zshrc, "latin1")).toBe(rc);
    },
  );

  it("upgrades an older one-line block in place in every rc file it finds", async () => {
    const pinata = await createPinata();
    const old = "alias ll=ls\n# pinata begin\nexport PATH=x\n# pinata end\nalias la=ls\n";
    const files = [".zshrc", ".bashrc", ".bash_profile"].map((name) => join(pinata.home, name));

    await Promise.all(files.map((file) => writeFile(file, old)));

    expect(await pinata.run("install")).toBe(0);
    expect(await Promise.all(files.map((file) => readFile(file, "utf8")))).toEqual(
      files.map(() => `alias ll=ls\n${BLOCK(pinata.home)}alias la=ls\n`),
    );
    expect(pinata.harness.stdout()).toContain(
      "ok Added ~/.local/bin to PATH and GIT_OPTIONAL_LOCKS=0 to ~/.bash_profile\n",
    );
  });

  it("edits a linked ~/.zshrc through the link, and leaves a link to a missing file alone", async () => {
    const pinata = await createPinata();
    const zshrc = join(pinata.home, ".zshrc");
    const bashrc = join(pinata.home, ".bashrc");
    const real = join(pinata.harness.root, "dotfiles", "zshrc");
    const missing = join(pinata.harness.root, "dotfiles", "bashrc");

    await mkdir(join(real, ".."), { recursive: true });

    await writeFile(real, "alias ll=ls\n");

    await symlink(real, zshrc);

    await symlink(missing, bashrc);

    expect(await pinata.run("install")).toBe(0);
    expect((await lstat(zshrc)).isSymbolicLink()).toBe(true);
    expect(await readFile(real, "utf8")).toBe(`alias ll=ls\n\n${BLOCK(pinata.home)}`);
    expect(await exists(missing)).toBe(false);
    expect(pinata.harness.stdout()).toContain(
      "! Left ~/.bashrc alone: it is a link to a file that does not exist\n",
    );
  });

  it("writes a non-ASCII home into the PATH block byte for byte", async () => {
    const pinata = await createPinata();
    const home = join(pinata.harness.root, "Café Мир");
    const zshrc = join(home, ".zshrc");

    await mkdir(home);

    pinata.harness.deps.home = home;
    pinata.harness.deps.env.PI_CODING_AGENT_DIR = pinata.harness.hostAgentDir;

    expect(await pinata.run("install")).toBe(0);
    expect(await readFile(zshrc)).toEqual(Buffer.from(`\n${BLOCK(home)}`, "utf8"));
  });

  it.each([
    ["a file of its own", (shim: string) => writeFile(shim, "#!/bin/sh\necho mine\n")],
    ["npm's pi link", (shim: string) => symlink("../lib/node_modules/pi/dist/cli.js", shim)],
  ])("refuses %s at ~/.local/bin/pi before it changes anything, and leaves it there", async (_, put) => {
    const pinata = await createPinata();

    await mkdir(join(pinata.shim, ".."), { recursive: true });

    await put(pinata.shim);

    expect(await pinata.run("install")).toBe(1);
    expect(pinata.harness.stderr()).toContain("  hint: move it away and run this again");
    expect(pinata.lines().filter((line) => line.startsWith("npm"))).toEqual([]);
    expect(await pinata.packages()).toEqual([]);
    expect(await exists(join(pinata.home, ".zshrc"))).toBe(false);
  });

  it("puts back on uninstall the managed link it replaced", async () => {
    const pinata = await createPinata();
    const managed = join(pinata.harness.hostAgentDir, "bin", "pi");
    const target = join(pinata.packageDir, "launcher", "bin", "pi-dev.js");

    await mkdir(join(pinata.shim, ".."), { recursive: true });

    await symlink(managed, pinata.shim);

    expect(await pinata.run("install")).toBe(0);
    expect(await readFile(pinata.shim, "utf8")).toBe(shimScript(target));

    await writeFile(join(pinata.harness.stateDir, "salt"), "salt");

    expect(await pinata.run("uninstall")).toBe(0);
    expect(await readlink(pinata.shim)).toBe(managed);
  });

  it.each([
    [
      "an older pinata's link",
      (shim: string) => symlink("/old/node/lib/node_modules/@zharskiy/pinata/launcher/bin/pi.js", shim),
    ],
    [
      "its own script for another launcher",
      (shim: string) => writeFile(shim, shimScript("/old/launcher/bin/pi.js")),
    ],
    [
      "its own script for this launcher with an older hint",
      (shim: string, target: string) =>
        writeFile(shim, shimScript(target).replace(" under the Node", " globally under the Node"), {
          mode: 0o755,
        }),
    ],
    [
      "its own script for this launcher that is not executable",
      (shim: string, target: string) => writeFile(shim, shimScript(target), { mode: 0o644 }),
    ],
  ])("replaces %s with the script for this launcher", async (_, put) => {
    const pinata = await createPinata();
    const target = join(pinata.packageDir, "launcher", "bin", "pi-dev.js");

    await mkdir(join(pinata.shim, ".."), { recursive: true });

    await put(pinata.shim, target);

    expect(await pinata.run("install")).toBe(0);
    expect((await lstat(pinata.shim)).isFile()).toBe(true);
    expect((await lstat(pinata.shim)).mode & 0o111).not.toBe(0);
    expect(await readFile(pinata.shim, "utf8")).toBe(shimScript(target));
    expect(pinata.harness.stdout()).toContain("ok Made pi start in the sandbox (~/.local/bin/pi)\n");
  });

  it.each(BROKEN)("leaves an rc file with a broken marker pair alone", async (text) => {
    const pinata = await createPinata();
    const zshrc = join(pinata.home, ".zshrc");

    await writeFile(zshrc, text);

    expect(await pinata.run("install")).toBe(0);
    expect(await readFile(zshrc, "utf8")).toBe(text);
    expect(pinata.harness.stdout()).toContain(
      '! Left ~/.zshrc as it is: it has a "# pinata begin" or "# pinata end" line without its pair\n',
    );
  });

  it.each([["install"], ["update"]])(
    "refuses %s without a host pi before it changes anything",
    async (command, ...args) => {
      const pinata = await createPinata({ global: true, hostPi: false });
      const agentDir = pinata.harness.hostAgentDir;

      expect(await pinata.run(command, ...args)).toBe(1);
      expect(pinata.harness.stderr()).toBe(
        [
          `pinata: pi is not installed on the host (no pi installed beside pinata, no managed pi in ${agentDir} and no pi in the global packages of the active Node's npm), and pinata does not install it`,
          `  hint: install pi with pi's own installer (curl -fsSL https://pi.dev/install.sh | sh), with npm install -g @earendil-works/pi-coding-agent under the Node version you use now, or beside pinata as a dependency of the project that installs it, then run pinata ${command} again`,
          "",
        ].join("\n"),
      );
      expect(pinata.harness.calls.filter((call) => call.interactive)).toEqual([]);
      expect(await pinata.packages()).toEqual([]);
      expect(await exists(pinata.shim)).toBe(false);
      expect(await exists(join(pinata.home, ".zshrc"))).toBe(false);
    },
  );

  it("links ~/.local/bin/pinata to the checkout, and uninstall removes the link", async () => {
    const pinata = await createPinata();
    const link = join(pinata.home, ".local", "bin", "pinata");
    const target = join(pinata.packageDir, "launcher", "bin", "pinata-dev.js");

    expect(await pinata.run("install")).toBe(0);
    expect(await readlink(link)).toBe(target);
    expect(pinata.harness.stdout()).toContain("ok Linked pinata to this checkout (~/.local/bin/pinata)\n");

    await writeFile(join(pinata.harness.stateDir, "salt"), "salt");

    expect(await pinata.run("uninstall")).toBe(0);
    expect(await exists(link)).toBe(false);
  });

  it("adds no pinata link to an npm install and removes a checkout's", async () => {
    const pinata = await createPinata({ global: true });
    const link = join(pinata.home, ".local", "bin", "pinata");

    expect(await pinata.run("install")).toBe(0);
    expect(await exists(link)).toBe(false);

    await symlink("/elsewhere/launcher/bin/pinata-dev.js", link);

    expect(await pinata.run("install")).toBe(0);
    expect(await exists(link)).toBe(false);
  });

  it("installs a package installed from a lockfile as it does an npm install", async () => {
    const pinata = await createPinata({ lockfile: true });

    expect(await pinata.run("install")).toBe(0);
    expect(await readFile(pinata.shim, "utf8")).toBe(
      shimScript(join(pinata.packageDir, "launcher", "bin", "pi.js")),
    );
    expect(await exists(join(pinata.home, ".local", "bin", "pinata"))).toBe(false);
  });

  it("leaves npm's own pinata link alone on install and uninstall", async () => {
    const pinata = await createPinata({ global: true });
    const link = join(pinata.home, ".local", "bin", "pinata");
    const npmLink = "../lib/node_modules/@zharskiy/pinata/launcher/bin/pinata.js";

    await mkdir(join(link, ".."), { recursive: true });

    await symlink(npmLink, link);

    expect(await pinata.run("install")).toBe(0);
    expect(await readlink(link)).toBe(npmLink);

    await writeFile(join(pinata.harness.stateDir, "salt"), "salt");

    expect(await pinata.run("uninstall")).toBe(0);
    expect(await readlink(link)).toBe(npmLink);
  });

  it.each([false, true])("leaves another tool's pinata link alone (global: %s)", async (global) => {
    const pinata = await createPinata({ global });
    const link = join(pinata.home, ".local", "bin", "pinata");
    const foreign = "/opt/other/bin/pinata";

    await mkdir(join(link, ".."), { recursive: true });

    await symlink(foreign, link);

    expect(await pinata.run("install")).toBe(global ? 0 : 1);
    expect(await readlink(link)).toBe(foreign);

    await mkdir(pinata.harness.stateDir, { recursive: true });

    await writeFile(join(pinata.harness.stateDir, "salt"), "salt");

    expect(await pinata.run("uninstall")).toBe(0);
    expect(await readlink(link)).toBe(foreign);
  });

  it("refuses another file at ~/.local/bin/pinata before it changes anything, and uninstall leaves it there", async () => {
    const pinata = await createPinata();
    const link = join(pinata.home, ".local", "bin", "pinata");

    await mkdir(join(link, ".."), { recursive: true });

    await writeFile(link, "#!/bin/sh\necho mine\n");

    expect(await pinata.run("install")).toBe(1);
    expect(pinata.harness.stderr()).toBe(
      `pinata: ${link} is not pinata's link\n  hint: move it away and run this again\n`,
    );
    expect(pinata.lines().filter((line) => line.startsWith("npm"))).toEqual([]);
    expect(await exists(pinata.shim)).toBe(false);

    await mkdir(pinata.harness.stateDir, { recursive: true });

    await writeFile(join(pinata.harness.stateDir, "salt"), "salt");

    expect(await pinata.run("uninstall")).toBe(0);
    expect(await readFile(link, "utf8")).toBe("#!/bin/sh\necho mine\n");
  });

  it.each([
    [["install", "extra"], 'pinata: unknown install option "extra"'],
    [["install", "--force"], 'pinata: unknown install option "--force"'],
    [["install", "--mcp"], 'pinata: unknown install option "--mcp"'],
    [["update", "1.0.0"], 'pinata: unknown update option "1.0.0"'],
    [["install", "--"], 'pinata: unknown install option "--"'],
    [["update", "--"], 'pinata: unknown update option "--"'],
    [["uninstall", "--"], 'pinata: unknown uninstall option "--"'],
  ])("refuses %j and names its usage", async (argv, message) => {
    const pinata = await createPinata();

    expect(await pinata.run(...argv)).toBe(1);
    expect(pinata.harness.stderr()).toMatch(
      new RegExp(`^${message.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}.*\n  hint: pinata ${argv[0]}`),
    );
    expect(pinata.lines()).toEqual([]);
  });

  it("prints the full help for --help on install, update and uninstall", async () => {
    const reference = await createPinata();
    const pinata = await createPinata();

    expect(await reference.run("help")).toBe(0);
    expect(await pinata.run("install", "--help")).toBe(0);
    expect(await pinata.run("update", "-h")).toBe(0);
    expect(await pinata.run("uninstall", "--help")).toBe(0);
    expect(pinata.harness.stdout()).toBe(reference.harness.stdout().repeat(3));
    expect(pinata.lines()).toEqual([]);
  });
});

const NO_ROOT_ERROR = (file: string) =>
  `pinata: ${file} has no workspaceRoot and PINATA_ROOT is not set, so there is no folder to share with the sandbox VM\n  hint: run pinata init in a terminal to choose the folder that holds your projects, or set PINATA_ROOT to it\n`;

const onTerminal = (pinata: Awaited<ReturnType<typeof createPinata>>) => {
  const input = fakeInput();
  const output = fakeOutput(100, 60);

  pinata.harness.deps.terminal = { ...pinata.harness.deps.terminal, stdin: input, stderr: output };

  return { input, output };
};

describe("pinata install's setup questions", () => {
  it("asks on a terminal with CI unset when neither the config nor PINATA_ROOT names the root", async () => {
    const pinata = await createPinata({ global: true, workspaceRoot: false });
    const { input, output } = onTerminal(pinata);
    const exit = pinata.run("install");

    await vi.waitFor(() => expect(input.isRaw && output.text().includes("step 1 of 3")).toBe(true), {
      interval: 5,
      timeout: 5000,
    });

    input.write(KEY.ctrlC);

    expect(await exit).toBe(130);
    expect(output.text()).toContain("Cancelled. Nothing was changed.");
    expect(await exists(pinata.harness.userConfigFile)).toBe(false);
  });

  it("asks nothing on a terminal when PINATA_ROOT names the root, and applies it", async () => {
    const pinata = await createPinata({ global: true, workspaceRoot: false, env: { PINATA_ROOT: "~/work" } });
    const { output } = onTerminal(pinata);

    await mkdir(join(pinata.home, "work"), { recursive: true });

    expect(await pinata.run("install")).toBe(0);
    expect(output.text()).toBe("");
    expect(JSON.parse(await readFile(pinata.harness.userConfigFile, "utf8"))).toEqual({
      workspaceRoot: "~/work",
    });
  });

  it("asks nothing on a terminal with CI set, and fails clearly when no root is known", async () => {
    const pinata = await createPinata({ global: true, workspaceRoot: false, env: { CI: "true" } });
    const { output } = onTerminal(pinata);

    expect(await pinata.run("install")).toBe(1);
    expect(output.text()).toBe("");
    expect(pinata.harness.stderr()).toBe(NO_ROOT_ERROR(pinata.harness.userConfigFile));
  });

  it("asks nothing on a terminal when the config names the root, even with the VM missing", async () => {
    const applied: VmDesired[] = [];
    const pinata = await createPinata({
      global: true,
      vm: {
        apply: async (desired) => {
          applied.push(desired);

          return "created";
        },
      },
    });
    const { input, output } = onTerminal(pinata);

    expect(await pinata.run("install")).toBe(0);
    expect(input.isRaw).toBe(false);
    expect(output.text()).toBe("");
    expect(applied).toHaveLength(1);
  });

  it("asks nothing without a terminal, and fails clearly when no root is known", async () => {
    const pinata = await createPinata({ global: true, workspaceRoot: false });

    expect(await pinata.run("install")).toBe(1);
    expect(pinata.harness.stderr()).toBe(NO_ROOT_ERROR(pinata.harness.userConfigFile));
  });
});
