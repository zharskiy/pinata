import { existsSync, mkdirSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { useTempDirs } from "../../../pi-extensions/test/framework/index.ts";
import { sweepStaleTempDirs, TEMP_DIR_PREFIX } from "../stale-temp-dirs.ts";

const temp = useTempDirs();

const HOUR_MS = 60 * 60 * 1000;

const NOW = Date.now();

const ageBy = (path: string, hours: number) => {
  const seconds = (NOW - hours * HOUR_MS) / 1000;

  utimesSync(path, seconds, seconds);
};

const dirAged = (root: string, name: string, hours: number) => {
  const path = join(root, name);

  mkdirSync(path);

  writeFileSync(join(path, "inner"), "x");

  ageBy(path, hours);

  return path;
};

describe("sweepStaleTempDirs", () => {
  it("removes only prefixed directories older than a day", async () => {
    const root = temp.make("stale-sweep-");

    const stale = dirAged(root, `${TEMP_DIR_PREFIX}old`, 25);
    const fresh = dirAged(root, `${TEMP_DIR_PREFIX}new`, 23);
    const launcherStale = dirAged(root, "pinata-test-engine-old", 25);
    const kept = ["pinata-live-vm-x", "pi-handoff-x", "pi-handoff", "pinata-engine-old"].map((name) =>
      dirAged(root, name, 25),
    );

    await sweepStaleTempDirs(root, NOW);

    expect([stale, launcherStale].some((path) => existsSync(path))).toBe(false);
    expect([fresh, ...kept].every((path) => existsSync(path))).toBe(true);
  });

  it("leaves prefixed files and links, and what a link points to", async () => {
    const root = temp.make("stale-sweep-");
    const target = dirAged(temp.make("stale-sweep-target-"), "kept", 25);

    const file = join(root, `${TEMP_DIR_PREFIX}file`);
    const link = join(root, `${TEMP_DIR_PREFIX}link`);

    writeFileSync(file, "x");

    ageBy(file, 25);

    symlinkSync(target, link);

    await sweepStaleTempDirs(root, NOW);

    expect([file, link, join(target, "inner")].every((path) => existsSync(path))).toBe(true);
  });

  it("removes a stale directory without following a link inside it", async () => {
    const root = temp.make("stale-sweep-");
    const target = dirAged(temp.make("stale-sweep-target-"), "kept", 0);
    const stale = join(root, `${TEMP_DIR_PREFIX}linked`);

    mkdirSync(stale);

    symlinkSync(target, join(stale, "repo"));

    ageBy(stale, 25);

    await sweepStaleTempDirs(root, NOW);

    expect(existsSync(stale)).toBe(false);
    expect(existsSync(join(target, "inner"))).toBe(true);
  });

  it("ignores a root it cannot read", async () => {
    await expect(sweepStaleTempDirs(join(temp.make("stale-sweep-"), "absent"), NOW)).resolves.toBeUndefined();
  });
});
