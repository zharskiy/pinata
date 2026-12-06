import { Writable } from "node:stream";
import { createBackend } from "../../../cli/index.ts";
import { createProcessRunner } from "../../../shared/index.ts";
import { engineSocket } from "./engine.ts";
import type { LiveSandbox } from "./sandbox.ts";

export type Secrets = Record<string, string>;

interface Finding {
  where: string;
  secret: string;
}

const FILESYSTEM = "tar -cf - --exclude=./proc --exclude=./sys --exclude=./dev -C / . 2>/dev/null; true";

const ENVIRONMENT = "env; printf '\\n'; cat /proc/[0-9]*/environ 2>/dev/null | tr '\\000' '\\n'; true";

const scanner = (secrets: Secrets) => {
  const longest = Math.max(...Object.values(secrets).map((value) => value.length));
  const found = new Set<string>();
  const state = { tail: Buffer.alloc(0), bytes: 0 };
  const needles = Object.entries(secrets).map(([name, value]) => ({ name, value: Buffer.from(value) }));

  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      const window = Buffer.concat([state.tail, chunk]);

      needles
        .filter((needle) => window.includes(needle.value))
        .forEach((needle) => {
          found.add(needle.name);
        });

      state.tail = window.subarray(Math.max(0, window.length - longest));

      state.bytes += chunk.length;

      callback();
    },
  });

  return { stream, found: () => [...found], bytes: () => state.bytes };
};

const scanContainer = async (containerId: string, script: string, secrets: Secrets) => {
  const backend = createBackend({
    home: "",
    stateDir: "",
    socketPath: engineSocket ?? "",
    runner: createProcessRunner(),
  });
  const out = scanner(secrets);
  const err = scanner(secrets);

  await backend.exec(
    { containerId, command: ["sh", "-c", script], env: {}, workdir: "/" },
    { stdout: out.stream, stderr: err.stream, tty: false },
  );

  return { found: [...out.found(), ...err.found()], bytes: out.bytes() };
};

export const sweepSandbox = async (
  sandbox: LiveSandbox,
  secrets: Secrets,
  env: Record<string, string> = {},
) => {
  const [filesystem, environment] = await sandbox.session(
    async (id) => [
      await scanContainer(id, FILESYSTEM, secrets),
      await scanContainer(id, ENVIRONMENT, secrets),
    ],
    { env },
  );
  const findings: Finding[] = [
    ...filesystem.found.map((secret) => ({ where: "container filesystem", secret })),
    ...environment.found.map((secret) => ({ where: "container env", secret })),
  ];

  console.log(`secret sweep: ${filesystem.bytes} bytes of filesystem scanned, ${findings.length} findings`);

  return { findings, scannedBytes: filesystem.bytes };
};
