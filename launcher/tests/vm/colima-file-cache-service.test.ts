import { spawnSync } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { RunResult } from "../../shared/index.ts";
import {
  createFileCacheService,
  DISABLE_SCRIPT,
  fileLimitOf,
  installScript,
  watcherScript,
} from "../../vm/file-cache-service.ts";
import { createVm } from "../../vm/vm.ts";
import { createFakeRunner } from "../support/fake-runner.ts";
import { tempDir, writeText } from "../support/temp-dir.ts";

const LIMIT = 32_767;

const SERVICE = "pinata-file-cache.service";

const SCRIPT = "/etc/pinata/file-cache.sh";

const UNIT = `/etc/systemd/system/${SERVICE}`;

const slabinfoWith = (activeInodes: number) =>
  `slabinfo - version: 2.1\n# name <active_objs> <num_objs> <objsize>\nfuse_inode ${activeInodes} 50000 896 36 8 : tunables 0 0 0 : slabdata 15 15 0\n`;

const fakeCommands = async (dir: string, bodies: Record<string, string>) => {
  const bin = join(dir, "bin");

  await writeText(join(dir, "log"), "");

  await Promise.all(
    Object.entries(bodies).map(async ([name, body]) => {
      const path = join(bin, name);

      await writeText(path, `#!/bin/sh\necho "${name} $*" >> "${join(dir, "log")}"\n${body}`);

      spawnSync("chmod", ["755", path]);
    }),
  );

  return { ...process.env, PATH: `${bin}:${process.env.PATH ?? ""}` };
};

const logOf = async (dir: string) =>
  (await readFile(join(dir, "log"), "utf8")).split("\n").filter((line) => line !== "");

const runInstall = async (root: string, limit: number) => {
  const env = await fakeCommands(root, { systemctl: "" });
  const result = spawnSync("sh", ["-s"], { input: installScript(limit, root), env });

  expect(result.status).toBe(0);

  return logOf(root);
};

const runWatcher = async (activeInodes: number, release: { frees: boolean }) => {
  const dir = tempDir("file-cache-watcher");
  const slabinfo = join(dir, "slabinfo");
  const script = join(dir, "watch.sh");
  const stopAtThirdSleep = `if [ "$(grep -c '^sleep' "${join(dir, "log")}")" -ge 3 ]; then kill -KILL $PPID; fi\n`;
  const freed = release.frees ? `printf '%s' '${slabinfoWith(900)}' > "${slabinfo}"\n` : "";
  const env = await fakeCommands(dir, { sleep: stopAtThirdSleep, sysctl: freed });

  await writeText(slabinfo, slabinfoWith(activeInodes));

  await writeText(script, watcherScript(LIMIT).replace("/proc/slabinfo", slabinfo));

  spawnSync("sh", [script], { env, timeout: 10_000 });

  return logOf(dir);
};

describe("the file cache watcher in the VM", () => {
  it("counts again every second below the limit", async () => {
    expect(await runWatcher(LIMIT - 1, { frees: false })).toEqual(["sleep 1", "sleep 1", "sleep 1"]);
  });

  it("drops the cache at the limit and goes back to counting every second when that freed it", async () => {
    expect(await runWatcher(LIMIT, { frees: true })).toEqual([
      "sysctl -q -w vm.drop_caches=2",
      "sleep 2",
      "sleep 1",
      "sleep 1",
    ]);
  });

  it("backs off when files held open keep the count at the limit after a drop", async () => {
    expect(await runWatcher(LIMIT, { frees: false })).toEqual([
      "sysctl -q -w vm.drop_caches=2",
      "sleep 2",
      "sleep 30",
      "sleep 1",
    ]);
  });
});

describe("installing the file cache service in the VM", () => {
  const RESTARTED = [
    "systemctl daemon-reload",
    `systemctl enable -q ${SERVICE}`,
    `systemctl restart ${SERVICE}`,
  ];

  it("writes the watcher and its unit, then reloads, enables and starts it", async () => {
    const root = tempDir("file-cache-install");

    expect(await runInstall(root, LIMIT)).toEqual(RESTARTED);
    expect(await readFile(join(root, SCRIPT), "utf8")).toBe(watcherScript(LIMIT));
    expect(await readFile(join(root, UNIT), "utf8")).toContain(`ExecStart=/bin/sh ${SCRIPT}\n`);
  });

  it("changes nothing and only makes sure it runs when it is current", async () => {
    const root = tempDir("file-cache-install");

    await runInstall(root, LIMIT);

    expect(await runInstall(root, LIMIT)).toEqual([`systemctl enable -q --now ${SERVICE}`]);
  });

  it("rewrites the watcher and restarts it when the limit changed", async () => {
    const root = tempDir("file-cache-install");

    await runInstall(root, LIMIT);

    expect(await runInstall(root, 16_383)).toEqual(RESTARTED);
    expect(await readFile(join(root, SCRIPT), "utf8")).toBe(watcherScript(16_383));
  });

  it("leaves another launch's half-written copy alone and installs only its own whole one", async () => {
    const root = tempDir("file-cache-install");
    const partial = join(root, `${SCRIPT}.new`);

    await writeText(partial, "#!/bin/sh\nlim");

    await runInstall(root, LIMIT);

    expect(await readFile(join(root, SCRIPT), "utf8")).toBe(watcherScript(LIMIT));
    expect(await readFile(partial, "utf8")).toBe("#!/bin/sh\nlim");
    expect(await readdir(join(root, "/etc/pinata"))).toEqual(["file-cache.sh", "file-cache.sh.new"]);
  });
});

describe("the file limit of the Mac", () => {
  it("is half the per-process limit or a quarter of the system-wide limit, whichever is lower", () => {
    expect(fileLimitOf("61440\n122880\n")).toBe(30_720);
    expect(fileLimitOf("10240\n122880\n")).toBe(5120);
    expect(fileLimitOf("61440\n40000\n")).toBe(10_000);
  });

  it("is unknown when sysctl does not report both limits", () => {
    expect(fileLimitOf("")).toBeUndefined();
    expect(fileLimitOf("61440\n")).toBeUndefined();
    expect(fileLimitOf("unknown oid\nx\n")).toBeUndefined();
  });
});

describe("ensuring the file cache service", () => {
  const serviceOf = (answer: () => Promise<RunResult>, host: { limit?: number } = { limit: LIMIT }) => {
    const sent: Array<{ command: string[]; input?: string; ownGroup?: boolean }> = [];
    const service = createFileCacheService({
      shell: (command, options) => {
        sent.push({ command, input: options.input, ownGroup: options.ownGroup });

        return answer();
      },
      limit: async () => host.limit,
    });

    return { service, sent };
  };

  const ok = async () => ({ code: 0, stdout: "", stderr: "" });

  it("installs it as root with the host's limit on stdin, in a process group a timeout ends whole", async () => {
    const { service, sent } = serviceOf(ok);

    await service.ensure(true);

    expect(sent).toEqual([{ command: ["sudo", "sh", "-s"], input: installScript(LIMIT), ownGroup: true }]);
  });

  it("stops and disables it when the release is off", async () => {
    const { service, sent } = serviceOf(ok);

    await service.ensure(false);

    expect(sent).toEqual([{ command: ["sudo", "sh", "-s"], input: DISABLE_SCRIPT, ownGroup: true }]);
  });

  it("installs nothing without a limit", async () => {
    const { service, sent } = serviceOf(ok, {});

    await service.ensure(true);

    expect(sent).toEqual([]);
  });

  it("never throws for an unreachable VM", async () => {
    const unreachable = serviceOf(() => Promise.reject(new Error("colima: command not found")));

    await expect(unreachable.service.ensure(true)).resolves.toBeUndefined();
    await expect(unreachable.service.ensure(false)).resolves.toBeUndefined();
  });

  it("reads whether the service is active, or that the VM does not answer, with the host's limit", async () => {
    const active = serviceOf(async () => ({ code: 0, stdout: "active\n", stderr: "" }));
    const inactive = serviceOf(async () => ({ code: 3, stdout: "inactive\n", stderr: "" }), {});
    const unreachable = serviceOf(() => Promise.reject(new Error("colima: command not found")));
    const stopped = serviceOf(async () => ({ code: 1, stdout: "", stderr: "VM is not running\n" }));

    expect(await active.service.read()).toEqual({ service: "active", limit: LIMIT });
    expect(active.sent).toEqual([{ command: ["systemctl", "is-active", SERVICE], ownGroup: undefined }]);
    expect(await inactive.service.read()).toEqual({ service: "inactive", limit: undefined });
    expect(await unreachable.service.read()).toEqual({ service: "unreachable", limit: LIMIT });
    expect(await stopped.service.read()).toEqual({ service: "unreachable", limit: LIMIT });
  });

  it("reaches the VM through colima ssh with the limit the host's sysctl gives", async () => {
    const home = tempDir("file-cache-vm");
    const fake = createFakeRunner((call) =>
      call.file === "/usr/sbin/sysctl" ? { stdout: "65535\n1048576\n" } : { code: 0 },
    );
    const vm = createVm({
      home,
      stateDir: home,
      runner: fake.runner,
      detect: async () => ({ available: true }),
    });

    await vm.ensureFileCacheRelease(true);

    const ssh = fake.calls.find((call) => call.file === "colima");

    expect(ssh?.args).toEqual(["ssh", "--profile", "pinata", "--", "sudo", "sh", "-s"]);
    expect(ssh?.options).toMatchObject({ input: installScript(LIMIT), ownGroup: true });
  });
});
