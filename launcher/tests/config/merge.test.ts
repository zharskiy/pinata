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
  vm: { cpus: 4, memoryGiB: 8, diskGiB: 80, releaseFileCache: false },
  sessions: { host: false },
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
  it("keeps the defaults of the keys the config leaves out, with the default as their source", () => {
    const { config, sources } = merge({ egress: { allow: ["mine.test"] } });

    expect(config.egress).toEqual({ allow: ["mine.test"], deny: [], privateHosts: [], hostMcp: [] });
    expect(config.sessions.host).toBe(true);
    expect(sources).toMatchObject({ "egress.allow": "config", "egress.deny": "default" });
  });

  it("lets the config set one key of an object and keeps the default of its sibling", () => {
    const { config, sources } = merge({ vm: { cpus: 4 } });

    expect(config.vm).toEqual({ cpus: 4, releaseFileCache: true });
    expect(sources).toMatchObject({ "vm.cpus": "config", "vm.releaseFileCache": "default" });
  });

  it("takes env.allow from the config as written", () => {
    const { config, sources } = merge({ env: { allow: ["EDITOR", "TERM"] } });

    expect(config.env.allow).toEqual(["EDITOR", "TERM"]);
    expect(sources["env.allow"]).toBe("config");
    expect(merge({}).sources["env.allow"]).toBe("default");
  });

  it("takes env.set from the config key by key, over defaults that set none", () => {
    const { config, sources } = merge({ env: { set: { CI: "1", LANG: "C.UTF-8" } } });

    expect(defaultConfig().env.set).toEqual({});
    expect(config.env).toEqual({ allow: defaultConfig().env.allow, set: { CI: "1", LANG: "C.UTF-8" } });
    expect(sources).toMatchObject({ "env.set": "config", "env.allow": "default" });
    expect(merge({}).sources["env.set"]).toBe("default");
  });

  it("keeps the default pids limit next to a configured open files limit and sends no default for the others", () => {
    const { config, sources } = merge({ resources: { openFiles: 65536 } });

    expect(config.resources).toEqual({ pids: 4096, openFiles: 65536 });
    expect(sources).toMatchObject({ "resources.pids": "default", "resources.openFiles": "config" });
    expect(sources["resources.shmMiB"]).toBeUndefined();
  });

  it("returns the defaults for no config", () => {
    expect(mergeConfig(defaultConfig()).config).toEqual(defaultConfig());
  });
});
