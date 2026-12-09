import type { RunResult } from "../shared/index.ts";

type VmShell = (command: string[], options: { input?: string; timeoutMs: number }) => Promise<RunResult>;

export interface FileCacheServiceDeps {
  shell: VmShell;
  limit: () => Promise<number | undefined>;
}

export const SERVICE = "pinata-file-cache.service";

export const SERVICE_DIR = "/etc/pinata";

export const UNIT_DIR = "/etc/systemd/system";

export const CHECK_INTERVAL_S = 1;

export const RELEASE_REST_S = 5;

const ENSURE_TIMEOUT_MS = 30_000;

const SCRIPT_END = "PINATA_FILE_CACHE_SCRIPT";

const UNIT_END = "PINATA_FILE_CACHE_UNIT";

export const watcherScript = (limit: number) => `#!/bin/sh
limit=${limit}
dry_run=\${1:-}
while :; do
  count=$(awk '$1 == "fuse_inode" { print $2 }' /proc/slabinfo)
  if [ "\${count:-0}" -ge "$limit" ]; then
    if [ "$dry_run" = "--dry-run" ]; then
      echo "would release at $count"
    else
      sysctl -q -w vm.drop_caches=2
    fi
    sleep ${RELEASE_REST_S}
  elif [ "$dry_run" = "--dry-run" ]; then
    echo "$count"
  fi
  sleep ${CHECK_INTERVAL_S}
done
`;

const serviceUnit = (scriptPath: string) => `[Unit]
Description=pinata: release the virtiofs file cache before macOS runs out of open files

[Service]
ExecStart=/bin/sh ${scriptPath}
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
`;

export const installScript = (limit: number, root = "") => {
  const scriptPath = `${SERVICE_DIR}/file-cache.sh`;
  const files = { script: `${root}${scriptPath}`, unit: `${root}${UNIT_DIR}/${SERVICE}` };

  return `set -e
changed=
place() {
  if cmp -s "$1.new" "$1"; then
    rm -f "$1.new"
  else
    mv -f "$1.new" "$1"
    changed=1
  fi
}
mkdir -p "${root}${SERVICE_DIR}" "${root}${UNIT_DIR}"
cat > "${files.script}.new" <<'${SCRIPT_END}'
${watcherScript(limit)}${SCRIPT_END}
place "${files.script}"
cat > "${files.unit}.new" <<'${UNIT_END}'
${serviceUnit(scriptPath)}${UNIT_END}
place "${files.unit}"
if [ -n "$changed" ]; then
  systemctl daemon-reload
  systemctl enable -q ${SERVICE}
  systemctl restart ${SERVICE}
else
  systemctl enable -q --now ${SERVICE}
fi
`;
};

export const DISABLE_SCRIPT = `systemctl disable -q --now ${SERVICE} 2>/dev/null || true
`;

export const createFileCacheService = (deps: FileCacheServiceDeps) => {
  const runInVm = (script: string) =>
    deps
      .shell(["sudo", "sh", "-s"], { input: script, timeoutMs: ENSURE_TIMEOUT_MS })
      .then((result) => result.code === 0)
      .catch(() => false);

  const ensure = async (release: boolean) => {
    if (!release) {
      return runInVm(DISABLE_SCRIPT);
    }

    const limit = await deps.limit().catch(() => undefined);

    return limit === undefined ? false : runInVm(installScript(limit));
  };

  return { ensure };
};
