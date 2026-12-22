import { chmod, mkdir, rm, symlink } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { type AddressInfo, createServer as createNetServer, type Socket } from "node:net";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runPinata } from "../../cli/index.ts";
import { configVolumeName } from "../../container/index.ts";
import { type ExecIo, type ExecSpec, installIdOf, LABELS } from "../../engine/index.ts";
import { registerLaunch } from "../../launches/index.ts";
import type { DenialRecord } from "../../proxy/index.ts";
import { GUEST_PATHS, processMark, sha256Hex } from "../../shared/index.ts";
import type { Vm } from "../../vm/index.ts";
import {
  createFakeBackend,
  createHarness,
  type DoctorCheck,
  doctorCheck,
  doctorReport,
  fakeHarness,
  HOST_PI_VERSION,
  noHostPiLine,
  unreachable,
  writePathPi,
} from "./harness.ts";

interface Probes {
  env?: string;
  auth?: string;
  mcp?: string;
  routeExit?: number;
  mcpListExit?: number;
  ruleAnswer?: string;
  mcpAuth?: string;
  settings?: string;
  sandboxTls?: string;
}

const SANDBOX_TRUSTS = JSON.stringify({
  chain: [],
  verdicts: [null],
  extraCaEnv: "/etc/ssl/certs/ca-certificates.crt",
});

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((cleanup) => cleanup()));
});

const PREAMBLE_LINE = /^PINATA [0-9a-f]{64}$/;

const afterPreamble = (socket: Socket, admit: (socket: Socket) => void) => {
  const state = { pending: Buffer.alloc(0) };

  const onData = (chunk: Buffer) => {
    state.pending = Buffer.concat([state.pending, chunk]);

    const end = state.pending.indexOf("\n");

    if (end === -1) {
      return;
    }

    socket.off("data", onData);

    if (!PREAMBLE_LINE.test(state.pending.subarray(0, end).toString("utf8"))) {
      socket.destroy();

      return;
    }

    socket.pause();

    socket.unshift(state.pending.subarray(end + 1));

    admit(socket);

    socket.resume();
  };

  socket.on("data", onData);
};

const healthServer = async (status: number) => {
  const server: Server = createServer((_request, response) => {
    response.writeHead(status, { "content-type": "application/json" });

    response.end('{"ok":true}');
  });
  const gate = createNetServer((socket) =>
    afterPreamble(socket, (admitted) => server.emit("connection", admitted)),
  );

  await new Promise<void>((resolve) => gate.listen(0, "127.0.0.1", resolve));

  cleanups.push(() => new Promise<void>((resolve) => gate.close(() => resolve())));

  return (gate.address() as AddressInfo).port;
};

const isReadyWait = (spec: ExecSpec) =>
  spec.command[0] === "sh" && spec.command[2]?.includes(GUEST_PATHS.ready) === true;

const answering =
  (probes: Probes, containerEnv: (containerId: string) => string = () => "TERM=xterm-256color\n") =>
  (spec: ExecSpec, io: ExecIo): number => {
    const write = (text: string) => {
      io.stdout.write(text);

      return 0;
    };
    const answers: Record<string, () => number> = {
      env: () => write(probes.env ?? containerEnv(spec.containerId)),
      sh: () => (isReadyWait(spec) ? 0 : (probes.routeExit ?? 1)),
      pi: () => {
        io.stderr.write("docs: connection refused\n");

        return probes.mcpListExit ?? 0;
      },
      node: () =>
        (spec.command.at(-1) ?? "").includes("getPeerCertificate")
          ? write(`${probes.sandboxTls ?? SANDBOX_TRUSTS}\n`)
          : write(`${probes.ruleAnswer ?? "200"}\n`),
    };

    const command = spec.command[0] === "timeout" ? spec.command.slice(2) : spec.command;

    return answers[command[0] ?? ""]?.() ?? 127;
  };

const GUEST_FILES: Array<[keyof Probes, string]> = [
  ["auth", "auth.json"],
  ["mcp", "mcp.json"],
  ["mcpAuth", "mcp-auth.json"],
  ["settings", "settings.json"],
];

const guestBackend = async (probes: Probes, vm?: Partial<Vm>) => {
  const specEnv = (containerId: string) =>
    Object.entries(fake.containers.get(containerId)?.spec?.env ?? {})
      .map(([name, value]) => `${name}=${value}\n`)
      .join("");
  const fake = createFakeBackend({
    exec: answering(probes, (containerId) => `TERM=xterm-256color\n${specEnv(containerId)}`),
    vm,
  });

  await Promise.all(
    GUEST_FILES.map(([key, name]) => {
      const text = probes[key];

      return typeof text === "string" ? fake.writeGuestFile(name, text) : undefined;
    }),
  );

  return fake;
};

const hostSection = async (prepared: boolean) => [
  "Host",
  `  ok pi                ${HOST_PI_VERSION} at ~/.pi/agent/bin/pi; the sandbox runs the same version`,
  expect.stringMatching(
    /^ {2}ok pi command {8}~\/\.local\/bin\/pi starts \/.+\/launcher\/bin\/pi(-dev)?\.js$/,
  ),
  "  ok provider hosts    1 built-in providers with known hosts",
  expect.stringMatching(/^ {2}ok sessions {10}~\/\.pi\/agent\/sessions\/--.+-repo-- \(host pi lists them/),
  ...(prepared ? ["  ok host side"] : []),
];

const SHARES_UNKNOWN = "  -  vm shares         colima has not written the shares of profile pinata yet";

const NO_PARENT = "  -  parent proxy      no parent proxy configured";

const NOT_INSPECTED = "  ok tls inspection    not inspected";

const EXAMPLE_AUTH = { example: { type: "api_key", key: "real-secret-value-1234567890" } };

const RULE = "example login";

const RULE_NOTE = " (rule derived:auth:example:key)";

interface DoctorOptions {
  probes?: Probes;
  health?: number;
  userConfig?: unknown;
  hostAuth?: unknown;
  vm?: Partial<Vm>;
  hostSettings?: unknown;
  denials?: DenialRecord[];
  args?: string[];
  prepare?: (harness: Awaited<ReturnType<typeof createHarness>>) => Promise<void>;
  plant?: (fake: Awaited<ReturnType<typeof guestBackend>>, stateDir: string) => void;
}

const doctorWith = async (options: DoctorOptions = {}) => {
  const port = await healthServer(options.health ?? 200);
  const fake = await guestBackend(options.probes ?? {}, options.vm);
  const harness = await createHarness({
    backend: () => fake.backend,
    denials: options.denials ?? [],
    proxy: {
      ensure: async () => ({ proxy: { pid: 77, port, start: "", inputHash: "h" }, notices: [] }),
    },
  });

  if (options.userConfig !== undefined) {
    await harness.writeJson(harness.userConfigFile, options.userConfig);
  }

  if (options.hostAuth !== undefined) {
    await harness.writeJson(join(harness.hostAgentDir, "auth.json"), options.hostAuth);
  }

  if (options.hostSettings !== undefined) {
    await harness.writeJson(join(harness.hostAgentDir, "settings.json"), options.hostSettings);
  }

  await options.prepare?.(harness);

  options.plant?.(fake, harness.stateDir);

  const code = await runPinata(["doctor", ...(options.args ?? ["--verbose"])], harness.deps);
  const stdout = harness.stdout();

  return { code, stdout, report: doctorReport(stdout), fake, harness, port };
};

const check = (stdout: string, name: string) => doctorCheck(stdout, name);

const blocked = (checks: DoctorCheck[]) => checks.filter((entry) => entry.name.startsWith("blocked "));

describe("pinata doctor", () => {
  it("reports every check by area with a result line, in one container removed like a launch, and nothing on stderr", async () => {
    const { code, stdout, port, fake, harness } = await doctorWith();
    const container = fake.execs[0]?.spec.containerId;

    expect(stdout.split("\n")).toEqual([
      ...(await hostSection(true)),
      "",
      "Sandbox",
      SHARES_UNKNOWN,
      "  ok vm",
      "  -  vm size           colima did not report the size of profile pinata",
      "  ok file cache        the release service is active in the VM and releases at 30720 cached files",
      expect.stringMatching(/^ {2}ok image {13}pinata-sandbox:[0-9a-f]{12} sha256:built-1$/),
      "  ok container",
      "  ok sync",
      "  ok sessions share    writable at the host path",
      "",
      "Network",
      `  ok proxy             pid 77 port ${port}`,
      "  ok proxy health      the proxy answers its health check",
      NO_PARENT,
      "  ok isolation         no direct route to the internet (tried 1.1.1.1:443)",
      NOT_INSPECTED,
      "  ok tls in sandbox    the container trusts TLS to pi.dev through the sandbox proxy",
      "  ok mcp               pi mcp list connects to every enabled server",
      "",
      "Credentials",
      "  -  trust             no credential rule, so the proxy adds no credential to any request",
      "",
      "Leak sweep",
      "  ok credential sweep  no credential in the environment, auth.json or mcp.json",
      "  ok mcp-auth sweep    no mcp-auth.json in the sandbox yet",
      "  ok settings sweep    no settings.json package carries a credential in its URL",
      "",
      "All checks passed.",
      "",
    ]);
    expect(harness.stderr()).toBe("");
    expect(code).toBe(0);
    expect(fake.execs.every((exec) => exec.spec.containerId === container && !exec.tty)).toBe(true);
    expect(fake.created.map((entry) => entry.summary.id)).toEqual([container]);
    expect(fake.containers.size).toBe(0);
  });

  it("checks trust and every credential rule host with its placeholder", async () => {
    const { stdout, fake } = await doctorWith({ probes: { ruleAnswer: "401" }, hostAuth: EXAMPLE_AUTH });
    const request = fake.execs.find(
      (exec) => exec.spec.command[0] === "node" && (exec.spec.command[2] ?? "").includes("AbortSignal"),
    );

    expect(check(stdout, "trust")).toMatchObject({
      status: "ok",
      detail: "the container trusts the proxy's certificate for models.example.test",
    });
    expect(check(stdout, RULE)).toMatchObject({
      status: "fail",
      detail: `https://models.example.test/ answered HTTP 401 with the placeholder${RULE_NOTE}`,
    });
    expect(request?.spec.command.at(-1)).toMatch(/^Bearer pinata-[0-9a-f]{24}$/);
    expect(request?.spec.command[2]).toContain("AbortSignal.timeout(15000)");
    expect(JSON.stringify(fake.execs.map((exec) => exec.spec))).not.toContain("real-secret-value");
  });

  const refusal = (rule: string, reason: string, port = 443): DenialRecord => ({
    time: 1_700_000_000_500,
    host: "models.example.test",
    port,
    rule,
    reason,
  });

  const doctorWithRefusals = (ruleAnswer: string, denials: DenialRecord[]) =>
    doctorWith({ probes: { ruleAnswer }, hostAuth: EXAMPLE_AUTH, denials });

  it("says why the proxy refused a rule host that resolves to a private address, once, with the config to edit", async () => {
    const reason =
      "models.example.test resolves only to restricted addresses (10.1.2.3 is a private network address)";
    const { code, stdout, report, harness } = await doctorWithRefusals("error 0", [
      refusal("private-address", reason),
    ]);

    expect(check(stdout, RULE)).toMatchObject({
      status: "fail",
      detail: `https://models.example.test/: the sandbox proxy refused it${RULE_NOTE}`,
      reasons: [reason],
      hint: `add models.example.test to egress.privateHosts in ${harness.userConfigFile}`,
    });
    expect(stdout.split("resolves only to restricted addresses")).toHaveLength(2);
    expect(blocked(report.checks)).toEqual([]);
    expect(report.notices).toEqual([]);
    expect(code).toBe(1);
  });

  it("keeps the fetch error when the only refusal is for another port, and warns about that port as blocked", async () => {
    const { stdout, harness } = await doctorWithRefusals("error 0", [
      refusal("private-address", "models.example.test resolves only to restricted addresses", 8443),
    ]);

    expect(check(stdout, RULE)).toMatchObject({
      status: "fail",
      detail: `https://models.example.test/: 0${RULE_NOTE}`,
    });
    expect(check(stdout, "blocked models.example.test:8443")).toMatchObject({
      status: "warn",
      detail: "models.example.test resolves only to restricted addresses",
      hint: `add models.example.test to egress.privateHosts in ${harness.userConfigFile}`,
    });
    expect(harness.stderr()).toBe("");
  });

  it("fails the trust check on a certificate error, without the clock hint, and the mcp check inside", async () => {
    const { code, stdout } = await doctorWith({
      probes: { ruleAnswer: "error SELF_SIGNED_CERT_IN_CHAIN", mcpListExit: 1 },
      hostAuth: EXAMPLE_AUTH,
    });

    expect(check(stdout, "trust")).toMatchObject({
      status: "fail",
      detail: "models.example.test: SELF_SIGNED_CERT_IN_CHAIN",
      reasons: [],
    });
    expect(check(stdout, "trust")?.hint).toBeUndefined();
    expect(check(stdout, "mcp")).toMatchObject({
      status: "fail",
      detail: "pi mcp list exited 1: docs: connection refused",
    });
    expect(code).toBe(1);
  });

  it("fails the sandbox layer when the host trusts pi.dev and the container does not", async () => {
    const { code, stdout } = await doctorWith({
      probes: {
        sandboxTls: JSON.stringify({
          chain: [],
          verdicts: ["UNABLE_TO_GET_ISSUER_CERT_LOCALLY"],
          extraCaEnv: "/etc/ssl/certs/ca-certificates.crt",
        }),
      },
    });

    expect(check(stdout, "tls inspection")?.status).toBe("ok");
    expect(check(stdout, "tls in sandbox")).toMatchObject({
      status: "fail",
      detail: "the host trusts TLS to pi.dev, the container does not: UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
      reasons: [
        "the container's system store (NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt) does not hold the public roots",
      ],
    });
    expect(code).toBe(1);
  });

  it("runs pi mcp list under a 30 s timeout and fails when it runs out", async () => {
    const { code, stdout, fake } = await doctorWith({ probes: { mcpListExit: 124 } });

    expect(fake.execs.map((exec) => exec.spec.command)).toContainEqual([
      "timeout",
      "30",
      "pi",
      "mcp",
      "list",
    ]);
    expect(check(stdout, "mcp")).toMatchObject({
      status: "fail",
      detail: "pi mcp list did not finish in 30 s",
    });
    expect(code).toBe(1);
  });

  it("fails the sweep on an mcp.json header or stdio env value that is not a placeholder", async () => {
    const { stdout } = await doctorWith({
      probes: {
        mcp: JSON.stringify({
          mcpServers: {
            docs: {
              url: "https://docs.example.test/mcp",
              headers: { Authorization: "Bearer real-secret-1234567890" },
            },
            tool: {
              command: "tool",
              env: { TOOL_TOKEN: "pinata-0123456789abcdef01234567", MODE: "fast" },
            },
          },
        }),
      },
    });

    expect(check(stdout, "credential sweep")).toMatchObject({
      status: "fail",
      detail: "1 finding in the environment, auth.json or mcp.json",
      reasons: [
        "/home/pi/.pi/agent/mcp.json holds a value other than a placeholder at mcpServers.docs.headers.Authorization",
      ],
    });
    expect(stdout).not.toContain("real-secret");
  });

  it("passes the sweep over the container's own environment, which holds no proxy token", async () => {
    const { stdout, fake } = await doctorWith();
    const env = Object.values(fake.created[0]?.spec?.env ?? {});
    const token = (fake.routes[0]?.preamble ?? "").replace("PINATA ", "");

    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(env.filter((value) => value.includes(token))).toEqual([]);
    expect(check(stdout, "credential sweep")).toMatchObject({
      status: "ok",
      detail: "no credential in the environment, auth.json or mcp.json",
    });
  });

  it("fails the sweep on secret-named variables and auth.json values other than the placeholder", async () => {
    const { code, stdout } = await doctorWith({
      probes: {
        env: "TERM=xterm\nGATEWAY_API_KEY=real-secret-value-1234567890\nSESSION_TOKEN=\nPLAIN=real-secret-value-1234567890\n",
        auth: JSON.stringify({ llm: { type: "api_key", key: "real-secret-value-1234567890" } }),
      },
    });

    expect(check(stdout, "credential sweep")).toMatchObject({
      status: "fail",
      detail: "2 findings in the environment, auth.json or mcp.json",
      reasons: [
        "environment variable GATEWAY_API_KEY holds a value other than the placeholder",
        "/home/pi/.pi/agent/auth.json holds a value other than the placeholder at llm.key",
      ],
    });
    expect(stdout).not.toContain("real-secret-value-1234567890");
    expect(code).toBe(1);
  });

  it("fails the container check on a refused mount table, starts nothing, and finishes the report", async () => {
    const { code, stdout, fake } = await doctorWith({
      prepare: async (harness) => {
        await harness.writeJson(harness.userConfigFile, {
          mounts: { volumes: [join(harness.repoRoot, "node_modules")] },
        });
      },
    });

    expect(check(stdout, "container")).toMatchObject({
      status: "fail",
      detail: expect.stringContaining("inside one another, refusing"),
    });
    expect(check(stdout, "sandbox checks")).toMatchObject({
      detail: "not run, because starting the container failed",
    });
    expect(check(stdout, "tls inspection")).toMatchObject({ status: "ok" });
    expect(stdout).toContain("1 check failed (container).");
    expect(fake.created).toEqual([]);
    expect(code).toBe(1);
  });

  it("removes only its own container when another launch of the repository is live", async () => {
    const port = await healthServer(200);
    const { fake, harness } = await fakeHarness({
      fake: { exec: answering({}) },
      proxy: {
        ensure: async () => ({ proxy: { pid: 77, port, start: "", inputHash: "h" }, notices: [] }),
      },
    });

    await registerLaunch(harness.stateDir, {
      ...(await processMark()),
      launchId: "00000000000000cc",
      pid: process.pid,
      repoHash: sha256Hex(harness.repoRoot),
      startedAt: 1,
    });

    const other = fake.addContainer({
      name: "other-launch",
      labels: {
        [LABELS.managed]: "true",
        [LABELS.role]: "agent",
        [LABELS.repoHash]: sha256Hex(harness.repoRoot),
        [LABELS.launchId]: "00000000000000cc",
      },
      state: "running",
      image: "x",
    });

    await runPinata(["doctor", "--verbose"], harness.deps);

    expect([...fake.containers.keys()]).toEqual([other]);
  });

  it("strips a credential from a host settings package URL before the sync, says so in the notices, and the settings sweep passes", async () => {
    const { stdout, report, harness } = await doctorWith({
      hostSettings: {
        packages: ["npm:fine", { source: "git:https://user:hunter2@git.example.test/team/ext.git" }],
      },
    });

    expect(check(stdout, "settings sweep")).toMatchObject({
      status: "ok",
      detail: "no settings.json package carries a credential in its URL",
    });
    expect(report.notices).toEqual([
      "settings.json package git.example.test carried a credential in its URL; it was removed inside the sandbox",
    ]);
    expect(harness.stderr()).toBe("");
    expect(`${harness.stdout()}${harness.stderr()}`).not.toContain("hunter2");
  });

  it("fails the mcp-auth sweep on a token that is not a placeholder", async () => {
    const { code, stdout } = await doctorWith({
      probes: {
        mcpAuth: JSON.stringify({
          "mcp__docs|https://docs.example.test/mcp": {
            tokens: { access_token: "real-access-token-0123456789", token_type: "Bearer" },
          },
        }),
      },
    });

    expect(check(stdout, "mcp-auth sweep")).toMatchObject({
      status: "fail",
      detail:
        "mcp-auth.json holds a token that is not a placeholder (mcp__docs|https://docs.example.test/mcp)",
    });
    expect(stdout).not.toContain("real-access-token");
    expect(code).toBe(1);
  });

  it("fails the mcp-auth sweep on a file larger than the volume read bound", async () => {
    const { code, stdout } = await doctorWith({
      probes: { mcpAuth: JSON.stringify({ padding: "a".repeat(1024 * 1024) }) },
    });

    expect(check(stdout, "mcp-auth sweep")).toMatchObject({
      status: "fail",
      detail: "mcp-auth.json in the sandbox is not a JSON object",
    });
    expect(code).toBe(1);
  });

  it("fails when the container reaches the internet directly", async () => {
    const { code, stdout } = await doctorWith({ probes: { routeExit: 0 } });

    expect(check(stdout, "isolation")).toMatchObject({
      status: "fail",
      detail: "the sandbox reaches 1.1.1.1:443 directly, outside the proxy",
    });
    expect(code).toBe(1);
  });

  it("fails the proxy check when its health check does not answer", async () => {
    const { code, stdout } = await doctorWith({ health: 503 });

    expect(check(stdout, "proxy health")).toMatchObject({
      status: "fail",
      detail: "the proxy does not answer its health check",
    });
    expect(code).toBe(1);
  });

  it("stops at the vm stage with the engine's hint when the VM engine is unreachable, still checks the host and exits 1", async () => {
    const reads: string[] = [];
    const fake = createFakeBackend({
      vm: {
        readFileCacheRelease: async () => {
          reads.push("read");

          return { service: "active" as const, limit: 30_720 };
        },
      },
    });
    const harness = await createHarness({ backend: () => unreachable(fake.backend) });

    expect(await runPinata(["doctor", "--verbose"], harness.deps)).toBe(1);
    expect(harness.stdout().split("\n")).toEqual([
      ...(await hostSection(false)),
      "",
      "Sandbox",
      SHARES_UNKNOWN,
      "  x  vm                the sandbox VM engine is unreachable at ~/.colima/pinata/docker.sock: socket missing",
      "     -> run pi, which starts the sandbox VM with its planned shares, or pinata init when ~/.colima/pinata does not exist",
      "  -  file cache        the sandbox VM is not running",
      "  -  sandbox checks    not run, because starting the VM failed",
      "",
      "Network",
      NO_PARENT,
      NOT_INSPECTED,
      "",
      "1 check failed (vm).",
      "",
    ]);
    expect(harness.stderr()).toBe("");
    expect(reads).toEqual([]);
  });

  it("runs no shares stage, so it never restarts the VM to share a path", async () => {
    const shared: string[][] = [];
    const { stdout } = await doctorWith({
      vm: {
        reconcile: async ({ needs }) => {
          shared.push(needs.map((entry) => entry.path));
        },
      },
    });

    expect([check(stdout, "vm")?.status, check(stdout, "host side")?.status]).toEqual(["ok", "ok"]);
    expect(check(stdout, "shares")).toBeUndefined();
    expect(shared).toEqual([]);
  });

  it("refuses a bind that holds the linked host sessions folder, as the launch does", async () => {
    const { stdout } = await doctorWith({
      prepare: async (harness) => {
        const data = join(harness.root, "data");

        await mkdir(join(data, "pi-sessions"), { recursive: true });

        await rm(join(harness.hostAgentDir, "sessions"), { recursive: true, force: true });

        await mkdir(harness.hostAgentDir, { recursive: true });

        await symlink(join(data, "pi-sessions"), join(harness.hostAgentDir, "sessions"));

        await harness.writeJson(harness.userConfigFile, {
          mounts: { binds: [{ source: data, target: "/etc/reference" }] },
        });
      },
    });

    expect(check(stdout, "vm shares")).toMatchObject({
      status: "fail",
      detail: expect.stringMatching(
        /^config: mounts\.binds\[0\]\.source: .*\/data overlaps .*\/data\/pi-sessions, which the sandbox already mounts$/,
      ),
    });
  });

  it("skips the sandbox and names the paths to share when the VM lacks one, starting nothing", async () => {
    const started: string[] = [];
    const { code, stdout, fake } = await doctorWith({
      vm: {
        coverage: async () => ({ shares: [], missing: ["/Volumes/work"] }),
        ensureRunning: async () => {
          started.push("vm");
        },
      },
    });

    expect(check(stdout, "vm shares")).toMatchObject({
      status: "warn",
      detail: "the sandbox VM does not share /Volumes/work",
      hint: "run pi once here while no other pi session runs, which shares it and restarts the VM, then pinata doctor again",
    });
    expect(check(stdout, "sandbox")).toMatchObject({
      status: "skip",
      detail: "not started until the VM shares /Volumes/work",
    });
    expect(["vm", "sandbox checks", "host side"].map((name) => check(stdout, name))).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(started).toEqual([]);
    expect(fake.created).toEqual([]);
    expect(code).toBe(0);
  });

  describe("vm size", () => {
    const sizeCheck = async (
      size: Vm["size"],
      machine?: { cpus: number; memoryGiB: number },
      userConfig?: unknown,
    ) => {
      const fake = createFakeBackend({ exec: answering({}), vm: { size } });
      const port = await healthServer(200);
      const harness = await createHarness({
        backend: () => fake.backend,
        machine,
        proxy: {
          ensure: async () => ({ proxy: { pid: 77, port, start: "", inputHash: "h" }, notices: [] }),
        },
      });

      if (userConfig !== undefined) {
        await harness.writeJson(harness.userConfigFile, userConfig);
      }

      const code = await runPinata(["doctor", "--verbose"], harness.deps);

      return { code, found: check(harness.stdout(), "vm size") };
    };

    it("warns with how to choose a size for a 2 CPU, 4 GiB profile without failing doctor", async () => {
      const { code, found } = await sizeCheck(async () => ({ cpus: 2, memoryGiB: 4 }));

      expect(found).toMatchObject({
        status: "warn",
        detail: "profile pinata has 2 CPUs and 4 GiB, below 8 CPUs and 10 GiB",
        hint: "choose Custom for the VM size in pinata init, or set vm in the config, while no other pi session runs",
      });
      expect(code).toBe(0);
    });
  });
});

describe("pinata doctor file cache", () => {
  const RUNNING = async () => ({ cpus: 8, memoryGiB: 10 });

  const fileCacheCheck = async (vm: Partial<Vm>, options: { platform?: NodeJS.Platform } = {}) => {
    const fake = createFakeBackend({ exec: answering({}), vm: { size: RUNNING, ...vm } });
    const port = await healthServer(200);
    const harness = await createHarness({
      backend: () => fake.backend,
      proxy: {
        ensure: async () => ({ proxy: { pid: 77, port, start: "", inputHash: "h" }, notices: [] }),
      },
    });

    const code = await runPinata(["doctor", "--verbose"], {
      ...harness.deps,
      platform: options.platform ?? "darwin",
    });

    return { code, found: check(harness.stdout(), "file cache") };
  };

  it("warns, without failing doctor, when the release service is not active", async () => {
    const { code, found } = await fileCacheCheck({
      readFileCacheRelease: async () => ({ service: "inactive" as const, limit: 30_720 }),
    });

    expect(found).toMatchObject({
      status: "warn",
      detail: "the release service is not active in the VM; it releases at 30720 cached files",
      hint: "the next pi launch installs and starts it",
    });
    expect(code).toBe(0);
  });
});

describe("pinata doctor on the host pi", () => {
  const hostPiCheck = async (
    prepare: (harness: Awaited<ReturnType<typeof createHarness>>) => Promise<void>,
    hostPi = true,
  ) => {
    const down = unreachable(createFakeBackend().backend);
    const harness = await createHarness({
      backend: () => down,
      ...(hostPi ? {} : { hostPi: false as const }),
    });

    await prepare(harness);

    await runPinata(["doctor", "--verbose"], harness.deps);

    return { harness, found: check(harness.stdout(), "pi") };
  };

  it("fails without a managed pi, even with a pi on PATH, with the error a launch gives", async () => {
    const { harness, found } = await hostPiCheck(async (harness) => {
      harness.deps.env.PATH = (await writePathPi(join(harness.root, "brew"), "1.7.0")).bin;
    }, false);
    const joined = `${found?.detail}\n  hint: ${found?.hint}`;

    expect(found).toMatchObject({ status: "fail" });
    expect(found?.reasons).toEqual(["a pi found only on PATH or in a project's node_modules is not used"]);
    expect(joined.replace("~/", `${harness.deps.home}/`)).toBe(noHostPiLine(harness.hostAgentDir));
    expect(check(harness.stdout(), "provider hosts")).toMatchObject({ status: "skip", detail: "no host pi" });
  });
});

describe("pinata doctor parent proxy", () => {
  const parentLine = async (url: (port: number) => string) => {
    const listener = createServer();

    await new Promise<void>((resolve) => listener.listen(0, "::1", resolve));

    cleanups.push(() => new Promise<void>((resolve) => listener.close(() => resolve())));

    const port = (listener.address() as AddressInfo).port;
    const down = unreachable(createFakeBackend().backend);
    const harness = await createHarness({ backend: () => down });

    harness.deps.env.HTTPS_PROXY = url(port);

    await runPinata(["doctor", "--verbose"], harness.deps);

    return { port, found: check(harness.stdout(), "parent proxy") };
  };

  it("connects to an IPv6 http parent proxy without its brackets", async () => {
    const { port, found } = await parentLine((listening) => `http://[::1]:${listening}`);

    expect(found).toMatchObject({
      section: "Network",
      status: "ok",
      detail: `[::1]:${port} accepts connections`,
    });
  });
});

describe("pinata doctor mcp sign-in checks", () => {
  it("reports one check per OAuth server from the host pi sign-in store, with the login command as the hint", async () => {
    const down = unreachable(createFakeBackend().backend);
    const harness = await createHarness({ backend: () => down });
    const now = harness.deps.now();

    await harness.writeJson(join(harness.hostAgentDir, "mcp.json"), {
      mcpServers: {
        docs: { url: "https://docs.example.test/mcp" },
        signed: { url: "https://signed.example.test/mcp" },
        keyed: { url: "https://keyed.example.test/mcp", headers: { Authorization: "Bearer x" } },
      },
    });

    await harness.writeJson(join(harness.hostAgentDir, "mcp-auth.json"), {
      "mcp__signed|https://signed.example.test/mcp": {
        tokens: { access_token: "real-access-token" },
        tokensExpireAt: now + 2 * 3_600_000,
      },
    });

    await runPinata(["doctor", "--verbose"], harness.deps);

    const servers = doctorReport(harness.stdout()).checks.filter(
      (entry) => entry.section === "Credentials" && entry.name.startsWith("mcp "),
    );

    expect(servers).toMatchObject([
      { status: "warn", name: "mcp docs", detail: "needs sign-in", hint: "run pi mcp login docs" },
      { status: "ok", name: "mcp signed", detail: "signed in on the host (expires in 2 h)" },
    ]);
    expect(servers[1]?.hint).toBeUndefined();
    expect(harness.stdout()).not.toContain("real-access-token");
  });
});

describe("pinata doctor by default", () => {
  const keptInVolume = async (
    label: (labels: Record<string, string>) => Record<string, string> | undefined,
  ) => {
    const fake = await guestBackend({});
    const inspect = fake.backend.inspectContainer;

    fake.backend.inspectContainer = async (id) => {
      const container = await inspect(id);

      if (container === undefined || fake.execs.length === 0) {
        return container;
      }

      const labels = label(container.labels);

      return labels === undefined ? undefined : { ...container, labels };
    };

    const port = await healthServer(200);
    const harness = await createHarness({
      backend: () => fake.backend,
      proxy: {
        ensure: async () => ({ proxy: { pid: 77, port, start: "", inputHash: "h" }, notices: [] }),
      },
    });

    await runPinata(["doctor"], harness.deps);

    return harness.stdout();
  };

  it("says where the running container keeps sessions when it is not the planned host dir", async () => {
    const stdout = await keptInVolume((labels) => ({
      ...labels,
      [LABELS.sessionDir]: "host pi uses a custom session dir",
    }));

    expect(check(stdout, "sessions share")).toMatchObject({
      status: "skip",
      detail:
        "the running container keeps sessions in its sandbox volume, not on the host (host pi uses a custom session dir)",
    });
    expect(check(stdout, "sessions")).toBeUndefined();
    expect(stdout).not.toContain("writable from the sandbox");
  });
});

type Harness = Awaited<ReturnType<typeof createHarness>>;

describe("pinata doctor pi command", () => {
  const piCommand = async (arrange: (harness: Harness) => Promise<unknown>) => {
    const harness = await createHarness();

    await arrange(harness);

    await runPinata(["doctor", "--verbose"], harness.deps);

    return check(harness.stdout(), "pi command");
  };

  const shimOf = (harness: Harness) => join(harness.deps.home, ".local", "bin", "pi");

  it("fails on a file that is not this pinata's executable pi script and says to run pinata install", async () => {
    const found = await piCommand((harness) => chmod(shimOf(harness), 0o644));

    expect(found).toMatchObject({
      status: "fail",
      detail:
        "~/.local/bin/pi is not the executable pi script of this pinata, so pi can start outside the sandbox",
      hint: "run pinata install",
    });
  });

  it("fails when another pi comes first on PATH, or when no pi is on PATH", async () => {
    const shadowed = await piCommand(async (harness) => {
      const other = await writePathPi(join(harness.root, "other"));

      harness.deps.env.PATH = `${other.bin}:${harness.deps.env.PATH}`;
    });
    const missing = await piCommand(async (harness) => {
      harness.deps.env.PATH = "";
    });

    expect(shadowed).toMatchObject({
      status: "fail",
      detail: expect.stringMatching(
        /^the first pi on PATH is \/.+\/other\/bin\/pi, not ~\/\.local\/bin\/pi, so pi can start outside the sandbox$/,
      ),
      hint: "open a new terminal, or put ~/.local/bin first on PATH",
    });
    expect(missing).toMatchObject({
      status: "fail",
      detail: "no pi is on PATH, not ~/.local/bin/pi, so pi can start outside the sandbox",
    });
  });
});

describe("pinata doctor on unused volumes", () => {
  const GIB = 1024 * 1024 * 1024;

  const plantVolume = (
    fake: Awaited<ReturnType<typeof guestBackend>>,
    name: string,
    install: string,
    size?: number,
  ) => {
    fake.volumes.add(name);

    fake.volumeLabels.set(name, { [LABELS.managed]: "true", [LABELS.install]: install });

    if (size !== undefined) {
      fake.volumeSizes.set(name, size);
    }
  };

  const removal = (names: string[], them: string) =>
    `run colima ssh --profile pinata -- docker volume rm ${names.join(" ")} to remove ${them}; pinata keeps ${them} so that a volume the config names again still holds its files`;

  const UNUSED = "used by no container and not named by mounts.volumes or services in the config";

  const lastLine = (stdout: string) => stdout.trimEnd().split("\n").at(-1);

  it("lists a volume of this install that no container uses and the config does not name, with its size and a removal command, and keeps the exit code", async () => {
    const baseline = await doctorWith();
    const { code, stdout, report, harness } = await doctorWith({
      plant: (fake, stateDir) => {
        plantVolume(fake, "pinata-shared-old", installIdOf(stateDir), 3 * GIB);
      },
    });

    expect(report.notices).toEqual([
      `volume pinata-shared-old (3.0 GiB) is ${UNUSED}`,
      removal(["pinata-shared-old"], "it"),
    ]);
    expect(code).toBe(baseline.code);
    expect(lastLine(stdout)).toBe(lastLine(baseline.stdout));
    expect(harness.stderr()).toBe("");
  });

  it("leaves out a volume the config names, one a stopped container mounts, and one of another install", async () => {
    const { report } = await doctorWith({
      userConfig: { mounts: { volumes: ["/opt/data"] } },
      plant: (fake, stateDir) => {
        const install = installIdOf(stateDir);

        plantVolume(fake, configVolumeName(stateDir, "/opt/data"), install, GIB);

        plantVolume(fake, "pinata-shared-kept", install, GIB);

        plantVolume(fake, "pinata-shared-foreign", "otherinstall", GIB);

        fake.addContainer(
          {
            name: "pinata-other-stopped",
            labels: { [LABELS.install]: "otherinstall" },
            state: "stopped",
            image: "x",
          },
          ["pinata-shared-kept"],
        );
      },
    });

    expect(report.notices).toEqual([]);
  });

  it("shows no volume notice when the engine cannot list volumes, and keeps the exit code", async () => {
    const { code, report } = await doctorWith({
      plant: (fake, stateDir) => {
        plantVolume(fake, "pinata-shared-old", installIdOf(stateDir), GIB);

        fake.backend.volumeUsage = async () => {
          throw new Error("engine busy");
        };
      },
    });

    expect(report.notices).toEqual([]);
    expect(code).toBe(0);
  });
});
