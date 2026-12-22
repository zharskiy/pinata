import { describe, expect, it } from "vitest";
import { isPlainObject } from "../../../shared/helpers/index.ts";
import { defaultConfig } from "../../config/defaults.ts";
import { getPath } from "../../config/index.ts";
import { mergeConfig } from "../../config/merge.ts";
import type { UserConfig } from "../../config/types.ts";
import { configKeys, validateConfig } from "../../config/validate.ts";

const merge = (config: UserConfig) => mergeConfig(defaultConfig(), config);

const COMPLETE_CONFIG: UserConfig = {
  image: {
    packages: ["chromium"],
    npmGlobal: ["tool@1.0.0"],
    dockerfile: "/etc/pinata/layer.Dockerfile",
    lockfile: "/etc/pinata/pnpm-lock.yaml",
  },
  credentials: {
    rules: [
      {
        id: "llm",
        host: "llm.corp.test",
        placeholder: "pinata-llm",
        secret: { env: "LLM_KEY" },
      },
    ],
    derive: { hosts: ["*.corp.test"] },
  },
  egress: {
    allow: ["llm.corp.test"],
    deny: ["paste.corp.test"],
    privateHosts: ["*.corp.internal"],
    hostMcp: ["jetbrains"],
  },
  tls: { extraCa: [{ file: "/etc/corp/ca.pem" }] },
  workspaceRoot: "/work",
  mounts: {
    volumes: ["~/.cache/pip", { target: "/opt/data", name: "data" }],
    binds: [{ source: "/etc/corp", target: "/etc/corp" }],
  },
  setup: [["npm", "ci"]],
  services: [{ name: "db", command: ["db"], memoryGiB: 1 }],
  env: { allow: ["EDITOR"], set: { CI: "1", EDITOR: "vi" } },
  resources: { pids: 8192, openFiles: 65536, shmMiB: 1024 },
  vm: { cpus: 4, memoryGiB: 8, diskGiB: 80 },
  terminal: { clipboard: false },
  writeBack: {
    enabled: false,
    exclude: { "settings.json": ["theme"] },
    add: { "pi-footer.json": { layout: { type: "json" } } },
  },
  update: { check: ["/usr/bin/check"], command: ["/usr/bin/update"] },
  daily: [["/usr/bin/tidy", "--quiet"]],
  agentFiles: ["prompts-extra", "team.md"],
};

const settableKeys = () => configKeys().filter((key) => key !== "$schema" && !key.includes("[]"));

const leafKeys = () => [
  ...settableKeys().filter((key) => {
    const value = getPath(COMPLETE_CONFIG, key);

    return value !== undefined && !isPlainObject(value);
  }),
  "env.set",
];

describe("mergeConfig with a config that sets every key", () => {
  it("is a valid config that sets every key", () => {
    expect(validateConfig(COMPLETE_CONFIG)).toEqual(COMPLETE_CONFIG);
    expect(settableKeys().filter((key) => getPath(COMPLETE_CONFIG, key) === undefined)).toEqual([]);
  });

  it("carries every key into the merged config with the config as its source", () => {
    const { config, sources } = merge(COMPLETE_CONFIG);

    leafKeys().forEach((key) => {
      const expected = getPath(COMPLETE_CONFIG, key);

      expect({ key, merged: getPath(config, key), source: sources[key] }).toEqual({
        key,
        merged: expected,
        source: "config",
      });
    });
  });
});

describe("mergeConfig with part of the keys", () => {
  it("keeps the defaults of the keys the config leaves out, with the default as their source and none for keys without a default", () => {
    const { config, sources } = merge({ egress: { allow: ["mine.test"] } });

    expect(config.egress).toEqual({ allow: ["mine.test"], deny: [], privateHosts: [], hostMcp: [] });
    expect(config.terminal.clipboard).toBe(true);
    expect(sources).toMatchObject({ "egress.allow": "config", "egress.deny": "default" });
    expect(sources["resources.shmMiB"]).toBeUndefined();
  });
});
