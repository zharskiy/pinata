import { mkdirSync, realpathSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildContainerSpec, forwardedEnv, mountedVolumes, volumePlan } from "../../container/index.ts";
import type { ContainerSpecInput } from "../../container/spec.ts";
import { installIdOf, type MountSpec } from "../../engine/index.ts";
import { isLauncherSetVariable, sha256Hex } from "../../shared/index.ts";
import { sandboxConfig } from "../support/sandbox-config.ts";
import { fileTempDir } from "../support/temp-dir.ts";

const repoRoot = "/work/repo";

const repoHash = sha256Hex(repoRoot);

const proxy = {
  url: "http://pinata-proxy:3128",
  network: { kind: "internal" as const, name: "pinata" },
};

const launchId = "0123456789abcdef";

const specInput = (overrides: Partial<ContainerSpecInput> = {}): ContainerSpecInput => ({
  workspace: { cwd: "/work/repo/src", repoRoot, gitCommonDir: "/work/repo/.git", isGitRepo: true },
  config: sandboxConfig(),
  image: { id: "sha256:image-abc" },
  stateDir: "/state",
  launchId,
  proxy,
  workspaceRoot: "/work",
  servicePorts: [],
  renderDir: "/state/render",
  hostSessions: { off: "host pi uses a custom session dir" },
  timeZone: "Europe/Berlin",
  ...overrides,
});

const scratch = realpathSync(fileTempDir("spec"));

const mountAt = (mounts: MountSpec[], target: string) => mounts.find((mount) => mount.target === target);

describe("buildContainerSpec", () => {
  it("names the container after the repo hash and the launch", () => {
    expect(buildContainerSpec(specInput()).name).toBe(`pinata-${repoHash.slice(0, 12)}-${launchId}`);
  });

  it("labels the container with its repo, its launch and its image", () => {
    expect(buildContainerSpec(specInput()).labels).toEqual({
      "pinata.role": "agent",
      "pinata.repo-hash": repoHash,
      "pinata.launch-id": launchId,
      "pinata.image-digest": "sha256:image-abc",
      "pinata.session-dir": "host pi uses a custom session dir",
    });
  });

  it("creates the container from the image id", () => {
    expect(buildContainerSpec(specInput()).image).toBe("sha256:image-abc");
  });

  it("binds the workspace root read-write at its own path and nothing narrower", () => {
    const binds = buildContainerSpec(specInput()).mounts.filter((mount) => mount.kind === "bind");

    expect(binds.filter((mount) => !mount.readOnly)).toEqual([
      { source: "/work", target: "/work", readOnly: false, kind: "bind" },
    ]);
    expect(binds.filter((mount) => mount.target.startsWith("/work/"))).toEqual([]);
  });

  it("keeps pi's agent dir on one named volume per install, the same for every repository, whatever USER says", () => {
    const agentVolume = `pinata-agent-${installIdOf("/state")}`;
    const other = { cwd: "/work/other", repoRoot: "/work/other", isGitRepo: false };

    expect(mountAt(buildContainerSpec(specInput()).mounts, "/home/pi/.pi/agent")).toEqual({
      source: agentVolume,
      target: "/home/pi/.pi/agent",
      readOnly: false,
      kind: "volume",
    });
    expect(
      mountAt(buildContainerSpec(specInput({ workspace: other })).mounts, "/home/pi/.pi/agent")?.source,
    ).toBe(agentVolume);
  });

  it("plans the agent volume and the mounts.volumes caches only", () => {
    const config = sandboxConfig({ mounts: { volumes: ["~/.npm"] } });
    const input = specInput({ config });
    const volumes = buildContainerSpec(input)
      .mounts.filter((mount) => mount.kind === "volume")
      .map((mount) => mount.source);

    expect(volumePlan(config, "/state").map((volume) => volume.name)).toEqual(volumes);
  });

  it("refuses a volume target inside the workspace root before the engine could make its mount point there", () => {
    const inside = sandboxConfig({ mounts: { volumes: ["/work/repo/reference"] } });
    const apart = sandboxConfig({ mounts: { volumes: ["/etc/reference"] } });

    expect(() => buildContainerSpec(specInput({ config: inside }))).toThrow(
      "mounts: the sandbox would mount /work/repo/reference and /work inside one another, refusing",
    );
    expect(() => buildContainerSpec(specInput({ config: apart }))).not.toThrow();
  });

  it("refuses a folder whose mount would cover a path the sandbox image needs", () => {
    const at = (repoRoot: string) => () =>
      buildContainerSpec(
        specInput({ workspace: { cwd: repoRoot, repoRoot, isGitRepo: false }, workspaceRoot: repoRoot }),
      );

    expect(at("/usr/local")).toThrow(
      "workspace: the sandbox would mount /usr/local over /usr, which the sandbox image needs, refusing",
    );
    expect(at("/root/repo")).toThrow("over /root");
    expect(at("/etc")).toThrow("over /etc/ssl");
    expect(at("/opt")).toThrow("over /opt/pinata");
    expect(at("/etc/ssl")).toThrow("over /etc/ssl");
    expect(at("/home")).toThrow("over /home/pi");
    expect(at("/tmp")).toThrow("over /tmp");
    expect(at("/tmp/pinata-handover")).toThrow("over /tmp/pinata-handover");
    expect(at("/tmp/pinata-ready/repo")).toThrow("over /tmp/pinata-ready");
    expect(at("/tmp/pinata-repo")).not.toThrow();
    expect(at("/etc/pinata")).not.toThrow();
    expect(at("/tmp-work/repo")).not.toThrow();
    expect(at("/usrx/app")).not.toThrow();
  });

  it("mounts a workspace in the usual host folders", () => {
    const at = (repoRoot: string) => () =>
      buildContainerSpec(
        specInput({ workspace: { cwd: repoRoot, repoRoot, isGitRepo: false }, workspaceRoot: repoRoot }),
      );

    expect(at("/Users/dev/src/app")).not.toThrow();
    expect(at("/Volumes/Projects/app")).not.toThrow();
    expect(at("/home/dev/app")).not.toThrow();
    expect(at("/opt/src/app")).not.toThrow();
    expect(at("/srv/app")).not.toThrow();
    expect(at("/var/lib/app")).not.toThrow();
    expect(at("/private/var/folders/x/app")).not.toThrow();
  });

  it("mounts a user volume at its home path under one name for every repository of the same state dir", () => {
    const config = sandboxConfig({ mounts: { volumes: ["~/.cache/pip"] } });
    const other = { cwd: "/work/other", repoRoot: "/work/other", isGitRepo: false };
    const name = `pinata-shared-${installIdOf("/state")}-${sha256Hex("~/.cache/pip").slice(0, 8)}`;
    const first = buildContainerSpec(specInput({ config }));
    const second = buildContainerSpec(specInput({ config, workspace: other }));

    expect(mountedVolumes(config, "/state")).toEqual([
      { identity: "~/.cache/pip", target: "/home/pi/.cache/pip", name },
    ]);
    expect(mountAt(first.mounts, "/home/pi/.cache/pip")).toEqual({
      source: name,
      target: "/home/pi/.cache/pip",
      readOnly: false,
      kind: "volume",
    });
    expect(mountAt(second.mounts, "/home/pi/.cache/pip")?.source).toBe(name);
    expect(mountedVolumes(config, "/other-state")[0]?.name).not.toBe(name);
  });

  it("mounts the render dir read-only at the guest render path", () => {
    expect(
      mountAt(buildContainerSpec(specInput({ renderDir: "/state/render/abc" })).mounts, "/opt/pinata/render"),
    ).toEqual({
      source: "/state/render/abc",
      target: "/opt/pinata/render",
      readOnly: true,
      kind: "bind",
    });
  });

  it("mounts no trust bundle, since the image fills the system store", () => {
    expect(
      buildContainerSpec(specInput()).mounts.some(
        (mount) => mount.target.startsWith("/etc/ssl") || mount.source.includes("trust"),
      ),
    ).toBe(false);
  });

  it("runs with a read-only root, an init process and exec tmpfs for /tmp and home, which Docker mounts noexec by default", () => {
    const spec = buildContainerSpec(specInput());

    expect(spec.readOnlyRoot).toBe(true);
    expect(spec.init).toBe(true);
    expect(spec.tmpfs).toEqual([
      { path: "/tmp", mode: "1777", exec: true },
      { path: "/home/pi", mode: "1777", exec: true },
    ]);
  });

  it("joins the proxy route's network", () => {
    expect(buildContainerSpec(specInput()).network).toEqual({ kind: "internal", name: "pinata" });
  });

  it("holds only the proxy and static sandbox settings, no forwarded terminal variables", () => {
    expect(buildContainerSpec(specInput()).env).toEqual({
      GIT_OPTIONAL_LOCKS: "0",
      TZ: "Europe/Berlin",
      HTTPS_PROXY: "http://pinata-proxy:3128",
      HTTP_PROXY: "http://pinata-proxy:3128",
      ALL_PROXY: "http://pinata-proxy:3128",
      NO_PROXY: "localhost,127.0.0.1,::1,pinata-proxy",
      https_proxy: "http://pinata-proxy:3128",
      http_proxy: "http://pinata-proxy:3128",
      all_proxy: "http://pinata-proxy:3128",
      no_proxy: "localhost,127.0.0.1,::1,pinata-proxy",
      NODE_USE_ENV_PROXY: "1",
      NODE_EXTRA_CA_CERTS: "/etc/ssl/certs/ca-certificates.crt",
      SSL_CERT_FILE: "/etc/ssl/certs/ca-certificates.crt",
      CURL_CA_BUNDLE: "/etc/ssl/certs/ca-certificates.crt",
      REQUESTS_CA_BUNDLE: "/etc/ssl/certs/ca-certificates.crt",
      PIP_CERT: "/etc/ssl/certs/ca-certificates.crt",
      CARGO_HTTP_CAINFO: "/etc/ssl/certs/ca-certificates.crt",
      GIT_SSL_CAINFO: "/etc/ssl/certs/ca-certificates.crt",
      GIT_TERMINAL_PROMPT: "0",
      PINATA: "1",
      PINATA_STATUS: "/opt/pinata/render/tools/status.json",
      PI_SKIP_VERSION_CHECK: "1",
      PI_TELEMETRY: "0",
      PI_CLIPBOARD_OSC52: "1",
    });
  });

  it("forwards only the terminal variables from the host, never a proxy, credential or pinata variable", () => {
    const hostEnv = {
      TERM: "xterm-256color",
      HTTPS_PROXY: "http://dev:hunter2@proxy.corp.example:8080",
      https_proxy: "http://dev:hunter2@proxy.corp.example:8080",
      SSL_CERT_FILE: "/etc/ssl/cert.pem",
      GITHUB_TOKEN: "ghp_abc",
      HOME: "/Users/dev",
      PATH: "/opt/homebrew/bin",
      PINATA: "0",
      BASH_ENV: "/host/rc",
      EDITOR: "vi",
    };

    expect(forwardedEnv({}, hostEnv, () => undefined)).toEqual({ TERM: "xterm-256color" });
  });

  it("names every variable it sets but its defaults as launcher-set, so env.set cannot set over it", () => {
    const spec = buildContainerSpec(
      specInput({
        hostSessions: { dir: "/Users/dev/.pi/agent/sessions/--work-repo--" },
        config: sandboxConfig({ mounts: { volumes: ["/opt/data"] } }),
        servicePorts: [5432],
      }),
    );
    const names = Object.keys(spec.env).filter((name) => !["GIT_OPTIONAL_LOCKS", "TZ"].includes(name));

    expect(names).toEqual(
      expect.arrayContaining([
        "HTTPS_PROXY",
        "NODE_EXTRA_CA_CERTS",
        "PI_CODING_AGENT_SESSION_DIR",
        "PINATA_AWAIT_HANDOVER",
        "PINATA_SERVICE_PORTS",
      ]),
    );
    expect(names.filter((name) => !isLauncherSetVariable(name))).toEqual([]);
  });

  it("keeps a credential-bearing terminal variable on the host and names it", () => {
    const notices: string[] = [];
    const hostEnv = {
      TERM: "xterm",
      TERM_PROGRAM: "https://dev:hunter2@term.corp.example/",
      COLORFGBG: "Bearer abc.def",
    };

    expect(forwardedEnv({}, hostEnv, (notice) => notices.push(notice))).toEqual({ TERM: "xterm" });
    expect(notices).toEqual([
      "TERM_PROGRAM holds a credential, so it stays on the host",
      "COLORFGBG holds a credential, so it stays on the host",
    ]);
  });

  it("sets the env.set values in the container next to the launcher's own variables", () => {
    const config = sandboxConfig({
      env: { set: { CI: "1", CHROME_PATH: "/usr/bin/chromium" } },
    });
    const env = buildContainerSpec(specInput({ config })).env;

    expect(env).toMatchObject({ CI: "1", CHROME_PATH: "/usr/bin/chromium", PINATA: "1" });
    expect(env).toEqual(expect.objectContaining(buildContainerSpec(specInput()).env));
  });

  it("gives way to an env.set value for a default it sets", () => {
    const config = sandboxConfig({ env: { set: { GIT_OPTIONAL_LOCKS: "1" } } });

    expect(buildContainerSpec(specInput({ config })).env.GIT_OPTIONAL_LOCKS).toBe("1");
  });

  it("sets the host's time zone, and an env.set TZ wins over it", () => {
    const config = sandboxConfig({ env: { set: { TZ: "UTC" } } });

    expect(buildContainerSpec(specInput()).env.TZ).toBe("Europe/Berlin");
    expect(buildContainerSpec(specInput({ config })).env.TZ).toBe("UTC");
  });

  it.each([undefined, "Etc/Unknown"])(
    "sets no TZ for the host zone %s, so the sandbox keeps UTC",
    (timeZone) => {
      expect(buildContainerSpec(specInput({ timeZone })).env).not.toHaveProperty("TZ");
    },
  );

  it("forwards no host value for a terminal variable env.set sets", () => {
    expect(
      forwardedEnv({ TMUX: "" }, { TERM: "xterm", TMUX: "/tmp/tmux-501/default" }, () => undefined),
    ).toEqual({
      TERM: "xterm",
    });
  });

  it("works in the repo root and carries the configured resources", () => {
    const config = sandboxConfig({
      resources: { pids: 8192, openFiles: 65536, shmMiB: 1024 },
    });
    const spec = buildContainerSpec(specInput({ config }));

    expect(spec.workdir).toBe(repoRoot);
    expect(spec.resources).toEqual({ pids: 8192, openFiles: 65536, shmMiB: 1024 });
  });
});

describe("buildContainerSpec with host sessions", () => {
  const dir = "/Users/dev/.pi/agent/sessions/--work-repo--";

  it("binds the whole sessions share read-write at its own path and points pi at the repository's folder", () => {
    const spec = buildContainerSpec(specInput({ hostSessions: { dir } }));
    const root = "/Users/dev/.pi/agent/sessions";

    expect(mountAt(spec.mounts, root)).toEqual({ source: root, target: root, readOnly: false, kind: "bind" });
    expect(mountAt(spec.mounts, dir)).toBeUndefined();
    expect(spec.env.PI_CODING_AGENT_SESSION_DIR).toBe(dir);
    expect(spec.labels["pinata.session-dir"]).toBe(dir);
    expect(mountAt(spec.mounts, "/home/pi/.pi/agent")?.kind).toBe("volume");
  });

  it("keeps sessions in the volume with no bind or env when off, and labels the reason", () => {
    const spec = buildContainerSpec(
      specInput({ hostSessions: { off: "host pi uses a custom session dir" } }),
    );

    expect(spec.mounts.some((mount) => mount.target.includes("/sessions"))).toBe(false);
    expect(spec.env.PI_CODING_AGENT_SESSION_DIR).toBeUndefined();
    expect(spec.labels["pinata.session-dir"]).toBe("host pi uses a custom session dir");
  });
});

describe("buildContainerSpec behind a linked agent dir", () => {
  it("binds the real paths of the sessions dir and the render dir, which the VM shares", () => {
    const real = join(scratch, "real-agent");
    const linked = join(scratch, "linked-agent");

    mkdirSync(join(real, "sessions", "--work-repo--"), { recursive: true });
    mkdirSync(join(real, "state", "vm", "render"), { recursive: true });
    symlinkSync(real, linked);

    const dir = join(linked, "sessions", "--work-repo--");
    const spec = buildContainerSpec(
      specInput({
        hostSessions: { dir },
        renderDir: join(linked, "state", "vm", "render"),
      }),
    );

    expect(mountAt(spec.mounts, join(linked, "sessions"))?.source).toBe(join(real, "sessions"));
    expect(mountAt(spec.mounts, "/opt/pinata/render")?.source).toBe(join(real, "state", "vm", "render"));
    expect(spec.env.PI_CODING_AGENT_SESSION_DIR).toBe(dir);
  });
});

describe("buildContainerSpec with services", () => {
  it("hands the forwarder the services' ports and their host", () => {
    const spec = buildContainerSpec(specInput({ servicePorts: [5432, 6379] }));

    expect(spec.env).toMatchObject({
      PINATA_SERVICE_PORTS: "5432 6379",
      PINATA_SERVICES_HOST: "pinata-services",
    });
  });

  it("starts no forwarder without ports", () => {
    const spec = buildContainerSpec(specInput({ servicePorts: [] }));

    expect(spec.env.PINATA_SERVICE_PORTS).toBeUndefined();
    expect(spec.env.PINATA_SERVICES_HOST).toBeUndefined();
  });
});
