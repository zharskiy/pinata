import type { CommandRunner, RunResult } from "../shared/index.ts";
import type { VmFileCacheRelease } from "./types.ts";

type VmShell = (
  command: string[],
  options: { input?: string; timeoutMs: number; ownGroup?: boolean },
) => Promise<RunResult>;

interface FileCacheServiceDeps {
  shell: VmShell;
  limit: () => Promise<number | undefined>;
}

const SERVICE = "pinata-file-cache.service";

const SCRIPT_PATH = "/etc/pinata/file-cache.sh";

const UNIT_PATH = `/etc/systemd/system/${SERVICE}`;

const ENSURE_TIMEOUT_MS = 30_000;

const READ_TIMEOUT_MS = 10_000;

export const fileLimitOf = (stdout: string) => {
  const [perProcess, total] = stdout.trim().split("\n").map(Number);

  if (perProcess === undefined || total === undefined || !(perProcess > 0) || !(total > 0)) {
    return undefined;
  }

  return Math.min(Math.floor(perProcess / 2), Math.floor(total / 4));
};

export const readFileLimit = async (runner: CommandRunner) => {
  const read = await runner
    .run("/usr/sbin/sysctl", ["-n", "kern.maxfilesperproc", "kern.maxfiles"], { timeoutMs: READ_TIMEOUT_MS })
    .catch(() => undefined);

  return read?.code === 0 ? fileLimitOf(read.stdout) : undefined;
};

export const watcherScript = (limit: number) => `#!/bin/sh
limit=${limit}
count() {
  awk '$1 == "fuse_inode" { n = $2 } END { print n + 0 }' /proc/slabinfo
}
while :; do
  if [ "$(count)" -ge "$limit" ]; then
    sysctl -q -w vm.drop_caches=2
    sleep 2
    if [ "$(count)" -ge "$limit" ]; then
      sleep 30
    fi
  fi
  sleep 1
done
`;

const serviceUnit = `[Unit]
Description=pinata: release the virtiofs file cache before macOS runs out of open files

[Service]
ExecStart=/bin/sh ${SCRIPT_PATH}
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
`;

export const installScript = (limit: number, root = "") => `set -e
changed=
place() {
  if cmp -s "$1.new.$$" "$1"; then
    rm -f "$1.new.$$"
  else
    mv -f "$1.new.$$" "$1"
    changed=1
  fi
}
mkdir -p "$(dirname "${root}${SCRIPT_PATH}")" "$(dirname "${root}${UNIT_PATH}")"
cat > "${root}${SCRIPT_PATH}.new.$$" <<'PINATA_FILE_CACHE_SCRIPT'
${watcherScript(limit)}PINATA_FILE_CACHE_SCRIPT
place "${root}${SCRIPT_PATH}"
cat > "${root}${UNIT_PATH}.new.$$" <<'PINATA_FILE_CACHE_UNIT'
${serviceUnit}PINATA_FILE_CACHE_UNIT
place "${root}${UNIT_PATH}"
if [ -n "$changed" ]; then
  systemctl daemon-reload
  systemctl enable -q ${SERVICE}
  systemctl restart ${SERVICE}
else
  systemctl enable -q --now ${SERVICE}
fi
`;

export const DISABLE_SCRIPT = `systemctl disable -q --now ${SERVICE} 2>/dev/null || true
`;

export const createFileCacheService = (deps: FileCacheServiceDeps) => {
  const runInVm = async (script: string) => {
    await deps
      .shell(["sudo", "sh", "-s"], { input: script, timeoutMs: ENSURE_TIMEOUT_MS, ownGroup: true })
      .catch(() => undefined);
  };

  const ensure = async (release: boolean) => {
    if (!release) {
      await runInVm(DISABLE_SCRIPT);

      return;
    }

    const limit = await deps.limit().catch(() => undefined);

    if (limit !== undefined) {
      await runInVm(installScript(limit));
    }
  };

  const read = async (): Promise<VmFileCacheRelease> => {
    const limit = await deps.limit().catch(() => undefined);
    const status = await deps
      .shell(["systemctl", "is-active", SERVICE], { timeoutMs: READ_TIMEOUT_MS })
      .catch(() => undefined);

    const answer = status?.stdout.trim() ?? "";
    const service = answer === "" ? "unreachable" : answer === "active" ? "active" : "inactive";

    return { service, limit };
  };

  return { ensure, read };
};
