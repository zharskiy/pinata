import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { RunResult } from "../../shared/index.ts";
import {
  CHECK_INTERVAL_S,
  createFileCacheService,
  DISABLE_SCRIPT,
  installScript,
  RELEASE_REST_S,
  SERVICE,
  SERVICE_DIR,
  UNIT_DIR,
  watcherScript,
} from "../../vm/file-cache-service.ts";
import { createVm } from "../../vm/vm.ts";
import { createFakeRunner } from "../support/fake-runner.ts";
import { tempDir, writeText } from "../support/temp-dir.ts";

const LIMIT = 32_767;

const SLABINFO_HEADER = "slabinfo - version: 2.1\n# name <active_objs> <num_objs> <objsize>\n";

const fakeCommands = async (dir: string, names: string[], body: string) => {
  const bin = join(dir, "bin");

  await Promise.all(
    names.map(async (name) => {
      const path = join(bin, name);

      await writeText(path, `#!/bin/sh\necho "${name} $*" >> "${join(dir, "log")}"\n${body}`);

      spawnSync("chmod", ["755", path]);
    }),
  );

  return bin;
};

const logOf = (dir: string) => readFile(join(dir, "log"), "utf8").then((text) => text.trim().split("\n"));

const runInstall = async (root: string, limit: number) => {
  const bin = await fakeCommands(root, ["systemctl"], "");

  await writeText(join(root, "log"), "");

  const result = spawnSync("sh", ["-s"], {
    input: installScript(limit, root),
    env: { ...process.env, PATH: `${bin}:${process.env.PATH ?? ""}` },
  });

  expect(result.status).toBe(0);

  return logOf(root).then((lines) => lines.filter((line) => line !== ""));
};

const runWatcher = async (activeInodes: number) => {
  const dir = tempDir("file-cache-watcher");
  const slabinfo = join(dir, "slabinfo");
  const script = join(dir, "watch.sh");
  const stopAfterSecondSleep = `if [ "$(grep -c '^sleep' "${join(dir, "log")}")" -ge 2 ]; then kill -TERM $PPID; fi\n`;
  const bin = await fakeCommands(dir, ["sleep", "sysctl"], stopAfterSecondSleep);

  await writeText(slabinfo, `${SLABINFO_HEADER}fuse_inode ${activeInodes} 50000 832 39 8 : tunables 0 0 0\n`);

  await writeText(script, watcherScript(LIMIT).replace("/proc/slabinfo", slabinfo));

  spawnSync("sh", [script], {
    env: { ...process.env, PATH: `${bin}:${process.env.PATH ?? ""}` },
    timeout: 10_000,
  });

  return logOf(dir);
};

describe("the file cache watcher in the VM", () => {
  it("drops the cache at the limit, then rests before it counts again", async () => {
    expect(await runWatcher(LIMIT)).toEqual([
      "sysctl -q -w vm.drop_caches=2",
      `sleep ${RELEASE_REST_S}`,
      `sleep ${CHECK_INTERVAL_S}`,
    ]);
  });

  it("only waits for the next count below the limit", async () => {
    expect(await runWatcher(LIMIT - 1)).toEqual([`sleep ${CHECK_INTERVAL_S}`, `sleep ${CHECK_INTERVAL_S}`]);
  });

  it("counts the active FUSE inodes of the slab allocator every second", () => {
    expect(watcherScript(LIMIT)).toContain(`limit=${LIMIT}\n`);
    expect(watcherScript(LIMIT)).toContain(`awk '$1 == "fuse_inode" { print $2 }' /proc/slabinfo`);
    expect(CHECK_INTERVAL_S).toBe(1);
  });
});

describe("installing the file cache service in the VM", () => {
  it("writes the watcher and its unit, then reloads, enables and starts it", async () => {
    const root = tempDir("file-cache-install");

    expect(await runInstall(root, LIMIT)).toEqual([
      "systemctl daemon-reload",
      `systemctl enable -q ${SERVICE}`,
      `systemctl restart ${SERVICE}`,
    ]);
    expect(await readFile(join(root, SERVICE_DIR, "file-cache.sh"), "utf8")).toBe(watcherScript(LIMIT));
    expect(await readFile(join(root, UNIT_DIR, SERVICE), "utf8")).toContain(
      `ExecStart=/bin/sh ${SERVICE_DIR}/file-cache.sh\n`,
    );
  });

  it("changes nothing and only makes sure it runs when it is current", async () => {
    const root = tempDir("file-cache-install");

    await runInstall(root, LIMIT);

    expect(await runInstall(root, LIMIT)).toEqual([`systemctl enable -q --now ${SERVICE}`]);
  });

  it("rewrites the watcher and restarts it when the limit changed", async () => {
    const root = tempDir("file-cache-install");

    await runInstall(root, LIMIT);

    expect(await runInstall(root, 16_383)).toEqual([
      "systemctl daemon-reload",
      `systemctl enable -q ${SERVICE}`,
      `systemctl restart ${SERVICE}`,
    ]);
    expect(await readFile(join(root, SERVICE_DIR, "file-cache.sh"), "utf8")).toContain("limit=16383\n");
  });
});

describe("ensuring the file cache service", () => {
  const serviceOf = (answer: () => Promise<RunResult>, host: { limit?: number } = { limit: LIMIT }) => {
    const sent: Array<{ command: string[]; input?: string }> = [];
    const service = createFileCacheService({
      shell: (command, options) => {
        sent.push({ command, input: options.input });

        return answer();
      },
      limit: async () => host.limit,
    });

    return { service, sent };
  };

  const ok = async () => ({ code: 0, stdout: "", stderr: "" });

  it("installs it as root with the host's limit on stdin", async () => {
    const { service, sent } = serviceOf(ok);

    expect(await service.ensure(true)).toBe(true);
    expect(sent).toEqual([{ command: ["sudo", "sh", "-s"], input: installScript(LIMIT) }]);
  });

  it("stops and disables it when the release is off", async () => {
    const { service, sent } = serviceOf(ok);

    expect(await service.ensure(false)).toBe(true);
    expect(sent).toEqual([{ command: ["sudo", "sh", "-s"], input: DISABLE_SCRIPT }]);
  });

  it("installs nothing without a limit", async () => {
    const { service, sent } = serviceOf(ok, {});

    expect(await service.ensure(true)).toBe(false);
    expect(sent).toEqual([]);
  });

  it("reports a failed or unreachable VM without throwing", async () => {
    const failed = serviceOf(async () => ({ code: 255, stdout: "", stderr: "not running" }));
    const unreachable = serviceOf(() => Promise.reject(new Error("colima: command not found")));

    expect(await failed.service.ensure(true)).toBe(false);
    expect(await unreachable.service.ensure(false)).toBe(false);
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

    expect(await vm.ensureFileCacheRelease?.(true)).toBe(true);

    const ssh = fake.calls.find((call) => call.file === "colima");

    expect(ssh?.args).toEqual(["ssh", "--profile", "pinata", "--", "sudo", "sh", "-s"]);
    expect(ssh?.options.input).toBe(installScript(LIMIT));
  });
});
