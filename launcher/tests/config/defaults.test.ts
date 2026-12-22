import { describe, expect, it } from "vitest";
import { isPlainObject } from "../../../shared/helpers/index.ts";
import { configuredKeys, withDefaults } from "../../config/defaults.ts";
import { getPath } from "../../config/index.ts";
import type { UserConfig } from "../../config/types.ts";
import { configKeys, validateConfig } from "../../config/validate.ts";

const COMPLETE_CONFIG: UserConfig = {
  image: {
    packages: ["chromium"],
    dockerfile: "/etc/pinata/layer.Dockerfile",
    lockfile: "/etc/pinata/pnpm-lock.yaml",
  },
  credentials: {
    rules: [
      {
        id: "llm",
        host: "llm.corp.test",
        placeholder: "pinata-llm",
        secret: { command: ["llm-token"] },
      },
    ],
  },
  egress: {
    allow: ["llm.corp.test"],
    privateHosts: ["git.corp.internal"],
    hostMcp: ["jetbrains"],
  },
  tls: { extraCa: [{ sha256: "0123456789abcdef".repeat(4) }] },
  workspaceRoot: "/work",
  mounts: {
    volumes: ["~/.cache/pip", { target: "/opt/data", source: "/srv/data" }],
  },
  setup: [["npm", "ci"]],
  services: [{ name: "db", command: ["db"], memoryGiB: 1 }],
  env: { set: { CI: "1", EDITOR: "vi" } },
  resources: { pids: 8192, openFiles: 65536, shmMiB: 1024 },
  vm: { cpus: 4, memoryGiB: 8, diskGiB: 80 },
  writeBack: {
    enabled: false,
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
  "writeBack.add",
];

describe("withDefaults with a config that sets every key", () => {
  it("is a valid config that sets every key", () => {
    expect(validateConfig(COMPLETE_CONFIG)).toEqual(COMPLETE_CONFIG);
    expect(settableKeys().filter((key) => getPath(COMPLETE_CONFIG, key) === undefined)).toEqual([]);
  });

  it("carries every key into the effective config and names it as set by the config", () => {
    const config = withDefaults(COMPLETE_CONFIG);

    leafKeys().forEach((key) => {
      expect({ key, value: getPath(config, key) }).toEqual({ key, value: getPath(COMPLETE_CONFIG, key) });
    });
    expect(configuredKeys(COMPLETE_CONFIG)).toEqual(leafKeys().sort());
  });
});

describe("withDefaults with part of the keys", () => {
  it("keeps the defaults of the keys the config leaves out and names only the keys it sets", () => {
    const config = { egress: { allow: ["mine.test"] }, resources: { shmMiB: 512 } };

    expect(withDefaults(config).egress).toEqual({ allow: ["mine.test"], privateHosts: [], hostMcp: [] });
    expect(withDefaults(config).resources).toEqual({ pids: 4096, shmMiB: 512 });
    expect(withDefaults(config).writeBack.enabled).toBe(true);
    expect(configuredKeys(config)).toEqual(["egress.allow", "resources.shmMiB"]);
  });
});
