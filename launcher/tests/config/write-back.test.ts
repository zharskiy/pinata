import { describe, expect, it } from "vitest";
import { withDefaults } from "../../config/defaults.ts";
import { BUILT_IN_WRITE_BACK } from "../../config/index.ts";
import type { UserConfig } from "../../config/types.ts";
import { configProblem, validateConfig } from "../../config/validate.ts";
import { copiedFilesOf, writeBackTableOf } from "../../config/write-back.ts";

const problemOf = (writeBack: unknown) => configProblem({ writeBack });

const added = (file: string, key: string, spec: unknown) => problemOf({ add: { [file]: { [key]: spec } } });

const effective = (writeBack: UserConfig["writeBack"]) =>
  writeBackTableOf(withDefaults(validateConfig({ writeBack })).writeBack);

describe("the writeBack key", () => {
  it("writes back exactly the built-in list when the config sets nothing", () => {
    expect(writeBackTableOf(withDefaults().writeBack)).toEqual(BUILT_IN_WRITE_BACK);
    expect(copiedFilesOf(withDefaults().writeBack)).toEqual([]);
  });

  it("adds the configured files beside the built-in list", () => {
    const table = effective({ add: { "pi-footer.json": { layout: { type: "json" } } } });

    expect(table).toEqual({ ...BUILT_IN_WRITE_BACK, "pi-footer.json": { layout: { type: "json" } } });
  });

  it("writes nothing back when disabled", () => {
    expect(effective({ enabled: false, add: { "pi-footer.json": { layout: { type: "json" } } } })).toEqual(
      {},
    );
  });

  it("copies in the added extension files, also when disabled, and never settings.json", () => {
    const add = {
      "settings.json": {},
      "pi-footer.json": { layout: { type: "json" } },
      "pi-notes.json": {},
    } as const;

    expect(copiedFilesOf({ enabled: false, add })).toEqual(["pi-footer.json", "pi-notes.json"]);
    expect(copiedFilesOf({ enabled: true, add: { ...add, "auth.json": {} } })).toEqual([
      "pi-footer.json",
      "pi-notes.json",
    ]);
  });
});

describe("the writeBack ceiling", () => {
  it.each(["auth.json", "models.json", "mcp.json", "mcp-auth.json", "trust.json"])(
    "never writes back %s",
    (file) => {
      expect(added(file, "x", { type: "json" })).toBe(
        `config: writeBack.add["${file}"] is never written back to the host`,
      );
    },
  );

  it.each([
    "other.json",
    "pi-.json",
    "pi-Foo.json",
    "pi-foo.yaml",
    "../pi-foo.json",
    "sub/pi-foo.json",
    "pinata/config.json",
  ])("refuses the file name %s", (file) => {
    expect(added(file, "x", { type: "json" })).toBe(
      `config: writeBack.add[${JSON.stringify(file)}] must be a pi-<name>.json file of lowercase letters, digits and dashes`,
    );
  });

  it("refuses added keys for settings.json, whose keys are built in", () => {
    expect(added("settings.json", "editorPaddingX", { type: "string" })).toBe(
      'config: writeBack.add["settings.json"] takes no added keys; only its built-in keys are written back',
    );
  });

  it("refuses a key name that is not a plain identifier", () => {
    ["", "a.b", "1a", "__proto__", "a b", "x".repeat(101)].forEach((key) => {
      expect(added("pi-footer.json", key, { type: "json" })).toMatch(/must be a key name of letters/);
    });
  });

  it("refuses unknown keys and wrong shapes", () => {
    expect(problemOf({ allow: {} })).toBe("config: writeBack.allow is not a known key");
    expect(problemOf({ enabled: "yes" })).toBe("config: writeBack.enabled must be true or false");
    expect(problemOf({ add: [] })).toBe("config: writeBack.add must be an object");
    expect(problemOf({ add: { "pi-footer.json": [] } })).toBe(
      'config: writeBack.add["pi-footer.json"] must be an object',
    );
  });
});

describe("writeBack value specs", () => {
  const spec = (value: unknown) => added("pi-footer.json", "k", value);

  it.each([{ type: "string" }, { type: "enum", values: ["a", 1, true] }, { type: "json" }])(
    "accepts %j",
    (value) => {
      expect(spec(value)).toBeUndefined();
    },
  );

  it.each([
    [{ type: "regex" }, 'writeBack.add["pi-footer.json"]["k"].type must be one of string, enum, json'],
    [{ type: "boolean" }, 'writeBack.add["pi-footer.json"]["k"].type must be one of string, enum, json'],
    [{ type: "string", maxLength: 9 }, 'writeBack.add["pi-footer.json"]["k"].maxLength is not a known key'],
    [{ type: "enum" }, 'writeBack.add["pi-footer.json"]["k"].values is required'],
    [{ type: "enum", values: [] }, 'writeBack.add["pi-footer.json"]["k"].values must not be empty'],
    [
      { type: "enum", values: [null] },
      'writeBack.add["pi-footer.json"]["k"].values[0] must be a string, a number or true or false',
    ],
    [
      { type: "enum", values: ["x".repeat(513)] },
      'writeBack.add["pi-footer.json"]["k"].values[0] must be at most 512 characters',
    ],
    ["json", 'writeBack.add["pi-footer.json"]["k"] must be an object'],
  ])("refuses %j", (value, message) => {
    expect(spec(value)).toBe(`config: ${message}`);
  });
});
