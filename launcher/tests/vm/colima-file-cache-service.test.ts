import { spawnSync } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { RunResult } from "../../shared/index.ts";
import {
  createFileCacheService,
  fileLimitOf,
  installScript,
  watcherScript,
} from "../../vm/file-cache-service.ts";
import { createVm } from "../../vm/vm.ts";
import { createFakeRunner } from "../support/fake-runner.ts";
import { tempDir, writeText } from "../support/temp-dir.ts";

const LIMIT = 16_383;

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

interface WatcherRun {
  start: number;
  laterCounts: number[];
  dropsTo?: number;
}

const runWatcher = async (run: WatcherRun) => {
  const dir = tempDir("file-cache-watcher");
  const log = join(dir, "log");
  const slabinfo = join(dir, "slabinfo");
  const counts = join(dir, "counts");
  const script = join(dir, "watch.sh");
  const setCount = (value: string) => `printf 'fuse_inode %s 50000 896\\n' "${value}" > "${slabinfo}"\n`;
  const nextCountOrStop = `next=$(head -n 1 "${counts}")
if [ -z "$next" ]; then kill -KILL $PPID; exit; fi
tail -n +2 "${counts}" > "${counts}.rest" && mv "${counts}.rest" "${counts}"
${setCount("$next")}`;
  const drop = run.dropsTo === undefined ? "" : setCount(String(run.dropsTo));
  const env = await fakeCommands(dir, { sleep: nextCountOrStop, sysctl: drop });

  await writeText(slabinfo, slabinfoWith(run.start));

  await writeText(counts, run.laterCounts.map((count) => `${count}\n`).join(""));

  await writeText(script, watcherScript(LIMIT).replace("/proc/slabinfo", slabinfo));

  spawnSync("sh", ["-c", `sh "${script}" >> "${log}"`], { env, timeout: 20_000 });

  return logOf(dir);
};

const DROP = "sysctl -q -w vm.drop_caches=2";

const POLL = "sleep 1";

const polls = (count: number, value: number) => Array.from({ length: count }, () => value);

describe("the file cache watcher in the VM", () => {
  it("counts again every second below the limit and drops nothing", async () => {
    const run = { start: LIMIT - 1, laterCounts: polls(5, LIMIT - 1), dropsTo: 0 };

    expect(await runWatcher(run)).toEqual(polls(6, 0).map(() => POLL));
  });

  it("drops the cache every second while a burst keeps the count above the limit, never resting", async () => {
    const burst = Array.from({ length: 40 }, (_, poll) => LIMIT + 1000 * poll);
    const lines = await runWatcher({ start: LIMIT, laterCounts: burst });

    expect(lines).toEqual(polls(41, 0).flatMap(() => [DROP, POLL]));
  });

  it("goes by the next poll, not by a count read right after the drop that is higher than before", async () => {
    const run = { start: LIMIT, laterCounts: [LIMIT - 1, LIMIT], dropsTo: LIMIT + 5000 };

    expect(await runWatcher(run)).toEqual([DROP, POLL, POLL, DROP, POLL]);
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

    expect(await runInstall(root, 8191)).toEqual(RESTARTED);
    expect(await readFile(join(root, SCRIPT), "utf8")).toBe(watcherScript(8191));
  });

  it("replaces and restarts the watcher an older release installed at the same limit", async () => {
    const root = tempDir("file-cache-install");

    await runInstall(root, LIMIT);

    await writeText(join(root, SCRIPT), `#!/bin/sh\nlimit=${LIMIT}\nwhile :; do sleep 30; done\n`);

    expect(await runInstall(root, LIMIT)).toEqual(RESTARTED);
    expect(await readFile(join(root, SCRIPT), "utf8")).toBe(watcherScript(LIMIT));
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
  it("is a quarter of the per-process or the system-wide limit, whichever is lower", () => {
    expect(fileLimitOf("61440\n122880\n")).toBe(15_360);
    expect(fileLimitOf("65535\n262144\n")).toBe(16_383);
    expect(fileLimitOf("10240\n122880\n")).toBe(2560);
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

    await service.ensure();

    expect(sent).toEqual([{ command: ["sudo", "sh", "-s"], input: installScript(LIMIT), ownGroup: true }]);
  });

  it("installs nothing without a limit", async () => {
    const { service, sent } = serviceOf(ok, {});

    await service.ensure();

    expect(sent).toEqual([]);
  });

  it("never throws for an unreachable VM", async () => {
    const unreachable = serviceOf(() => Promise.reject(new Error("colima: command not found")));

    await expect(unreachable.service.ensure()).resolves.toBeUndefined();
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

    await vm.ensureFileCacheRelease();

    const ssh = fake.calls.find((call) => call.file === "colima");

    expect(ssh?.args).toEqual(["ssh", "--profile", "pinata", "--", "sudo", "sh", "-s"]);
    expect(ssh?.options).toMatchObject({ input: installScript(LIMIT), ownGroup: true });
  });
});
