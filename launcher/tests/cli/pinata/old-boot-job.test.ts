import { writeFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { stateLayout } from "../../../shared/index.ts";
import type { VmInspect } from "../../../vm/index.ts";
import { createPinata } from "./support.ts";

const RUNNING: VmInspect = { state: "running", size: { cpus: 4, memoryGiB: 8, diskGiB: 60 }, shares: [] };

const BOOT_JOB = "/Library/LaunchDaemons/local.pinata.maxfiles.plist";

const REMOVE = [
  "/usr/bin/sudo -v",
  `/usr/bin/sudo /bin/rm -f ${BOOT_JOB}`,
  "/usr/bin/sudo /bin/launchctl bootout system/local.pinata.maxfiles",
];

type Pinata = Awaited<ReturnType<typeof createPinata>>;

const installed = async (tty: boolean, withBootJob = true) => {
  const pinata = await createPinata({
    bootJob: withBootJob ? "<plist/>" : undefined,
    vm: { inspect: async () => RUNNING },
  });

  await writeFile(stateLayout(pinata.harness.stateDir).salt, "salt");

  Object.assign(pinata.harness.deps.terminal.stdin, { isTTY: tty });

  return pinata;
};

const sudoLines = (pinata: Pinata) => pinata.lines().filter((line) => line.startsWith("/usr/bin/sudo"));

const sysctlCalls = (pinata: Pinata) =>
  pinata.harness.calls.filter((call) => call.file === "/usr/sbin/sysctl");

describe("pinata install and kern.maxfiles", () => {
  it("neither reads nor raises it and asks for no sudo", async () => {
    const pinata = await createPinata({ vm: { inspect: async () => RUNNING } });

    Object.assign(pinata.harness.deps.terminal.stdin, { isTTY: true });

    expect(await pinata.run("install")).toBe(0);
    expect(sudoLines(pinata)).toEqual([]);
    expect(sysctlCalls(pinata)).toEqual([]);
    expect(pinata.harness.stdout()).not.toContain("kern.maxfiles");
  });

  it("leaves an older install's boot job in place", async () => {
    const pinata = await createPinata({ bootJob: "<plist/>", vm: { inspect: async () => RUNNING } });

    Object.assign(pinata.harness.deps.terminal.stdin, { isTTY: true });

    expect(await pinata.run("install")).toBe(0);
    expect(sudoLines(pinata)).toEqual([]);
    expect(pinata.mac.bootJob).toBe("<plist/>");
  });
});

describe("pinata uninstall and an older install's boot job", () => {
  it("removes the boot job with sudo and says the value stays until a restart", async () => {
    const pinata = await installed(true);

    expect(await pinata.run("uninstall")).toBe(0);
    expect(sudoLines(pinata)).toEqual(REMOVE);
    expect(pinata.mac.bootJob).toBeUndefined();
    expect(pinata.harness.stdout()).toContain(
      `ok Removed the boot job ${BOOT_JOB}; kern.maxfiles stays at 1048576 until the Mac restarts\n`,
    );
  });

  it("asks for nothing when there is no boot job", async () => {
    const pinata = await installed(true, false);

    expect(await pinata.run("uninstall")).toBe(0);
    expect(sudoLines(pinata)).toEqual([]);
    expect(pinata.harness.stdout()).not.toContain("boot job");
  });

  it("keeps the boot job with --sandbox", async () => {
    const pinata = await installed(true);

    expect(await pinata.run("uninstall", "--sandbox")).toBe(0);
    expect(sudoLines(pinata)).toEqual([]);
    expect(pinata.mac.bootJob).toBe("<plist/>");
  });

  it("leaves the boot job off a terminal and prints the commands to run", async () => {
    const pinata = await installed(false);

    expect(await pinata.run("uninstall")).toBe(0);
    expect(sudoLines(pinata)).toEqual([]);
    expect(pinata.harness.stdout()).toContain(`run ${REMOVE[1]} and ${REMOVE[2]}\n`);
  });

  it("does nothing on a host other than macOS", async () => {
    const pinata = await installed(true);

    Object.assign(pinata.harness.deps, { platform: "linux" });

    expect(await pinata.run("uninstall")).toBe(0);
    expect(sudoLines(pinata)).toEqual([]);
    expect(pinata.mac.bootJob).toBe("<plist/>");
  });
});
