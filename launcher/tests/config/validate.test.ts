import { describe, expect, it } from "vitest";
import { configProblem, validateConfig } from "../../config/index.ts";

describe("validateConfig", () => {
  it("accepts a complete config and returns it", () => {
    const config = {
      $schema: "../schema/sandbox-config.schema.json",
      image: { packages: ["chromium"] },
      egress: {
        allow: ["github.com", "git.acme.test"],
      },
      workspaceRoot: "~/work",
      mounts: { volumes: ["~/.npm", { target: "/srv/ref", source: "~/ref" }] },
      setup: [["npm", "ci"]],
      env: { set: { EDITOR: "vi" } },
      resources: { pids: 8192, shmMiB: 512 },
    };

    expect(validateConfig(config)).toEqual(config);
  });

  it("reports unknown keys with the dotted key", () => {
    expect(configProblem({ egres: {} })).toBe("config: egres is not a known key");
    expect(configProblem({ egress: { allowed: [] } })).toBe("config: egress.allowed is not a known key");
    expect(configProblem({ credentials: { file: "/x" } })).toBe(
      "config: credentials.file is not a known key",
    );
  });

  it("escapes control, bidi and line separator characters of the keys and values it echoes", () => {
    expect(configProblem({ "a‮b\u007f\u0085 ": 1 })).toBe(
      "config: a\\u202Eb\\u007F\\u0085\\u2028 is not a known key",
    );
    expect(configProblem({ workspaceRoot: "rel\u007f‎" })).toBe(
      'config: workspaceRoot "rel\\u007F\\u200E" must be an absolute path or start with ~/',
    );
    expect(configProblem({ mounts: { volumes: ["~/a /.."] } })).toBe(
      'config: mounts.volumes[0] "~/a\\u2028/.." must not hold empty, . or .. segments',
    );
  });

  it("reports wrong types with the key", () => {
    expect(configProblem({ egress: { allow: "github.com" } })).toBe("config: egress.allow must be an array");
    expect(configProblem({ workspaceRoot: 3 })).toBe("config: workspaceRoot must be a string");
  });

  it("refuses the home dir as the workspace root and takes a folder on another volume", () => {
    expect(configProblem({ workspaceRoot: "~" })).toBe(
      "config: workspaceRoot ~ is the home dir, which would share all of it with the sandbox VM",
    );
    expect(configProblem({ workspaceRoot: "~/" })).toBe(
      "config: workspaceRoot ~/ is the home dir, which would share all of it with the sandbox VM",
    );
    expect(configProblem({ workspaceRoot: "/Volumes/Projects" })).toBeUndefined();
    expect(configProblem({ workspaceRoot: "~/work" })).toBeUndefined();
  });

  it("reads egress.allow as plain host names: underscores and any case, no IP, loopback or anything but a host name", () => {
    expect(configProblem({ egress: { allow: ["a_b.Corp.test"] } })).toBeUndefined();
    expect(
      ["10.0.0.5", "::1", "foo.123", "db.localhost", "*.acme.test"].map((entry) =>
        configProblem({ egress: { allow: [entry] } }),
      ),
    ).toEqual([
      "config: egress.allow[0] must not be an IP address",
      "config: egress.allow[0] must not be an IP address",
      "config: egress.allow[0] must not be an IP address",
      "config: egress.allow[0] must not name loopback",
      "config: egress.allow[0] must be a host name",
    ]);
  });

  it("takes an extra CA by sha256 fingerprint, colons and case optional", () => {
    const bare = "ab".repeat(32);
    const colons = Array.from({ length: 32 }, () => "AB").join(":");

    expect(configProblem({ tls: { extraCa: [{ sha256: bare }, { sha256: colons }] } })).toBe(undefined);
    expect(configProblem({ tls: { extraCa: [{ sha256: "ab".repeat(31) }] } })).toBe(
      "config: tls.extraCa[0].sha256 must be 64 hex digits, colons optional",
    );
    expect(configProblem({ tls: { extraCa: [{ sha256: `${"ab".repeat(31)}zz` }] } })).toBe(
      "config: tls.extraCa[0].sha256 must be 64 hex digits, colons optional",
    );
    expect(configProblem({ tls: { extraCa: [{ sha256: `:${bare}` }] } })).toBe(
      "config: tls.extraCa[0].sha256 must be 64 hex digits, colons optional",
    );
  });

  it("drops a trailing slash from volume targets", () => {
    expect(validateConfig({ mounts: { volumes: ["~/.npm/"] } })).toEqual({
      mounts: { volumes: ["~/.npm"] },
    });
  });

  it("sets literal env.set values and refuses a name the launcher sets, naming the key", () => {
    expect(configProblem({ env: { set: { CI: "1", PATH_EXTRA: "$HOME/bin", EMPTY: "" } } })).toBeUndefined();
    expect(
      configProblem({ env: { set: { JAVA_TOOL_OPTIONS: "-Dhttps.proxyHost=pinata-proxy" } } }),
    ).toBeUndefined();
    expect(configProblem({ env: { set: { GH_TOKEN: "pinata-github" } } })).toBeUndefined();
    expect(configProblem({ env: { set: { GIT_OPTIONAL_LOCKS: "1" } } })).toBeUndefined();
    expect(configProblem({ env: { set: { CI: "1", HOME: "x" } } })).toBe(
      'config: env.set["HOME"] is set by pinata and cannot be set',
    );
    expect(configProblem({ env: { set: { "1BAD": "x" } } })).toBe(
      'config: env.set["1BAD"] is not an environment variable name',
    );
    expect(configProblem({ env: { set: { CI: 1 } } })).toBe('config: env.set["CI"] must be a string');
    expect(configProblem({ env: { set: { CI: "a\u0000b" } } })).toBe(
      'config: env.set["CI"] must not contain a NUL character',
    );
    expect(configProblem({ env: { set: ["CI=1"] } })).toBe("config: env.set must be an object");
  });

  it("takes agentFiles names of the agent folder and refuses paths, secrets, pinata's and pi's own entries", () => {
    expect(configProblem({ agentFiles: ["agents", "team-notes.md", "_x"] })).toBeUndefined();
    [".env", "../x", "a/b", "-a", ""].forEach((name) => {
      expect(configProblem({ agentFiles: [name] })).toMatch(
        /^config: agentFiles\[0\] .* must be one file or folder name/,
      );
    });
    ["auth.json", "MCP.json", "sessions", "Pinata", "bin", "tools", "agents-skills"].forEach((name) => {
      expect(configProblem({ agentFiles: [name] })).toBe(
        `config: agentFiles[0] ${name} is never copied into the sandbox`,
      );
    });
    ["credentials", "id_ed25519", "Secrets", "token.json", "server.pem", "api-key"].forEach((name) => {
      expect(configProblem({ agentFiles: [name] })).toBe(
        `config: agentFiles[0] ${name} looks like a secret and is never copied into the sandbox`,
      );
    });
    expect(configProblem({ agentFiles: ["pi-team.json"] })).toBe(
      "config: agentFiles[0] pi-team.json is a settings file; list it in writeBack.add",
    );
    ["Skills", "settings.json"].forEach((name) => {
      expect(configProblem({ agentFiles: [name] })).toBe(
        `config: agentFiles[0] ${name} is always copied into the sandbox`,
      );
    });
  });

  it("takes a whole env.set value naming a variable pinata sets as a reference and refuses any other such name", () => {
    expect(
      configProblem({
        env: { set: { NOTICE: "$PINATA_SESSION_NOTICE", ID: "$PINATA_LAUNCH_ID", IN: "$PINATA" } },
      }),
    ).toBeUndefined();
    expect(configProblem({ env: { set: { A: "x$PINATA_LAUNCH_ID", B: "$HOME" } } })).toBeUndefined();
    expect(configProblem({ env: { set: { CI: "$PINATA_STATUS" } } })).toBe(
      'config: env.set["CI"] names PINATA_STATUS, which pinata does not set; use one of PINATA, PINATA_LAUNCH_ID, PINATA_SESSION_NOTICE',
    );
  });

  it("bounds the pids, open files and shm limits and takes whole numbers only", () => {
    expect(configProblem({ resources: { pids: 256, openFiles: 1048576, shmMiB: 1 } })).toBeUndefined();
    expect(configProblem({ resources: { pids: 255 } })).toBe("config: resources.pids must be at least 256");
    expect(configProblem({ resources: { openFiles: 1048577 } })).toBe(
      "config: resources.openFiles must be at most 1048576",
    );
    expect(configProblem({ resources: { openFiles: 1023 } })).toBe(
      "config: resources.openFiles must be at least 1024",
    );
    expect(configProblem({ resources: { shmMiB: 0 } })).toBe("config: resources.shmMiB must be at least 1");
    expect(configProblem({ resources: { shmMiB: 64.5 } })).toBe(
      "config: resources.shmMiB must be a whole number",
    );
  });

  it("names the value of a path, name or choice leaf, escaped when it is not printable, and never a host or credential value", () => {
    expect(configProblem({ mounts: { volumes: ["~/a/\u001b[31m/.."] } })).toBe(
      'config: mounts.volumes[0] "~/a/\\u001b[31m/.." must not hold empty, . or .. segments',
    );
    expect(configProblem({ workspaceRoot: "x".repeat(300) })).toBe(
      `config: workspaceRoot ${"x".repeat(200)}... must be an absolute path or start with ~/`,
    );
    expect(configProblem({ egress: { allow: ["https://user:sk-live@x.test"] } })).toBe(
      "config: egress.allow[0] must be a host name",
    );
    expect(
      configProblem({
        credentials: {
          rules: [{ id: "r", host: "x.test", placeholder: "sk-live", secret: { command: ["a"] } }],
        },
      }),
    ).toBe("config: credentials.rules[0].placeholder must start with pinata- or sk-pinata-");
  });

  it("takes update.check and update.command as an argv", () => {
    expect(
      configProblem({ update: { check: ["/bin/check"], command: ["/bin/update", "-y"] } }),
    ).toBeUndefined();
    expect(configProblem({ update: { check: [] } })).toBe("config: update.check must not be empty");
    expect(configProblem({ update: { command: ["/bin/a\0"] } })).toBe(
      "config: update.command[0] must not contain a NUL character",
    );
    expect(configProblem({ update: { check: "/bin/check" } })).toBe("config: update.check must be an array");
  });

  it("requires a JSON object", () => {
    expect(configProblem([])).toBe("config: must be a JSON object");
  });
});
