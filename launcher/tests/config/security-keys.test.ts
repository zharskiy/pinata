import { describe, expect, it } from "vitest";
import { configProblem, validateConfig } from "../../config/validate.ts";

const SECRET_VALUE = "sk-live-value-that-must-not-leak";

const rule = (overrides: Record<string, unknown> = {}) => ({
  id: "corp-llm",
  host: "llm.corp.test",
  placeholder: "pinata-corp",
  secret: { command: ["security", "find-generic-password", "-w"] },
  ...overrides,
});

const FULL_CONFIG = {
  credentials: { rules: [rule(), rule({ id: "second", placeholder: "sk-pinata-second" })] },
  egress: {
    allow: ["paste.example.test"],
    privateHosts: ["git.corp.internal"],
  },
  tls: { extraCa: [{ sha256: "0123456789abcdef".repeat(4) }] },
  image: {
    packages: ["chromium", "libnss3=2:3.87-1"],
    dockerfile: "/etc/pinata/layer.Dockerfile",
    lockfile: "/etc/pinata/pnpm-lock.yaml",
  },
};

describe("validateConfig with the credential, egress, tls and image keys", () => {
  it("accepts every key and returns the config", () => {
    expect(validateConfig(FULL_CONFIG)).toEqual(FULL_CONFIG);
  });

  it("refuses malformed rules with the dotted key", () => {
    const cases: Array<[unknown, string]> = [
      [{ id: "a" }, "credentials.rules[0].host is required"],
      [rule({ id: "has space" }), "credentials.rules[0].id must be letters, digits, dot, dash or underscore"],
      [
        rule({ id: "derived:auth" }),
        "credentials.rules[0].id must be letters, digits, dot, dash or underscore",
      ],
      [
        rule({ secret: { command: ["token"], ttlSeconds: 60 } }),
        "credentials.rules[0].secret.ttlSeconds is not a known key",
      ],
      [rule({ host: "*.corp.test" }), "credentials.rules[0].host must be a host name"],
      [rule({ host: "10.0.0.1" }), "credentials.rules[0].host must not be an IP address"],
      [rule({ host: "localhost" }), "credentials.rules[0].host must not name loopback"],
      [rule({ host: "llm.corp.test:443" }), "credentials.rules[0].host must be a host name"],
      [
        rule({ placeholder: "corp" }),
        "credentials.rules[0].placeholder must start with pinata- or sk-pinata-",
      ],
      [rule({ placeholder: undefined }), "credentials.rules[0].placeholder is required"],
      [rule({ secret: {} }), "credentials.rules[0].secret.command is required"],
      [rule({ secret: { command: [] } }), "credentials.rules[0].secret.command must not be empty"],
      [rule({ nope: "value" }), "credentials.rules[0].nope is not a known key"],
    ];

    cases.forEach(([entry, message]) => {
      expect(configProblem({ credentials: { rules: [JSON.parse(JSON.stringify(entry))] } })).toBe(
        `config: ${message}`,
      );
    });
  });

  it("refuses duplicate rule ids", () => {
    expect(configProblem({ credentials: { rules: [rule(), rule()] } })).toBe(
      "config: credentials.rules has a duplicate id",
    );
  });

  it("refuses private hosts that are IP literals, loopback or not a host name", () => {
    expect(configProblem({ egress: { privateHosts: ["10.1.2.3"] } })).toBe(
      "config: egress.privateHosts[0] must not be an IP address",
    );
    expect(configProblem({ egress: { privateHosts: ["::1"] } })).toBe(
      "config: egress.privateHosts[0] must not be an IP address",
    );
    expect(configProblem({ egress: { privateHosts: ["*.corp.test"] } })).toBe(
      "config: egress.privateHosts[0] must be a host name",
    );
    expect(configProblem({ egress: { privateHosts: ["localhost"] } })).toBe(
      "config: egress.privateHosts[0] must not name loopback",
    );
    expect(configProblem({ egress: { privateHosts: ["db.localhost"] } })).toBe(
      "config: egress.privateHosts[0] must not name loopback",
    );
  });

  it("checks the extra CA and image shapes", () => {
    const cases: Array<[unknown, string]> = [
      [{ tls: { extraCa: [{ sha256: 1 }] } }, "tls.extraCa[0].sha256 must be a string"],
      [{ tls: { extraCa: [{ file: "/etc/corp/ca.pem" }] } }, "tls.extraCa[0].file is not a known key"],
      [{ image: { packages: ["Bad Name"] } }, "image.packages[0] Bad Name must be a package name"],
      [
        { image: { dockerfile: "layer.Dockerfile" } },
        "image.dockerfile layer.Dockerfile must be an absolute path or start with ~/",
      ],
      [
        { image: { lockfile: "pnpm-lock.yaml" } },
        "image.lockfile pnpm-lock.yaml must be an absolute path or start with ~/",
      ],
    ];

    cases.forEach(([config, message]) => {
      expect(configProblem(config)).toBe(`config: ${message}`);
    });
  });

  it("never puts a configured value into a message", () => {
    const configs = [
      { egress: { parentProxy: `http://user:${SECRET_VALUE}@proxy.test:3128` } },
      { credentials: { rules: [rule({ placeholder: SECRET_VALUE })] } },
      { egress: { privateHosts: [`${SECRET_VALUE}:1`] } },
      { egress: { allow: [`${SECRET_VALUE}/path`] } },
    ];

    configs.forEach((config) => {
      const message = configProblem(config) ?? "";

      expect(message).not.toBe("");
      expect(message).not.toContain(SECRET_VALUE);
    });
  });
});
