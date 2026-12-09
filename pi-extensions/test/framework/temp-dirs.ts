import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll } from "vitest";
import { TEMP_DIR_PREFIX } from "../../../test/setup/stale-temp-dirs.ts";

export const useTempDirs = () => {
  const created: string[] = [];

  afterAll(() => {
    created.splice(0).forEach((dir) => {
      rmSync(dir, { recursive: true, force: true });
    });
  });

  const make = (prefix = "") => {
    const dir = mkdtempSync(join(tmpdir(), `${TEMP_DIR_PREFIX}${prefix}`));

    created.push(dir);

    return dir;
  };

  return { make };
};

export const usePrivateTmpdir = () => {
  const previous = process.env.TMPDIR;
  let dir = "";

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), `${TEMP_DIR_PREFIX}tmpdir-`));

    process.env.TMPDIR = dir;
  });

  afterAll(() => {
    if (previous === undefined) {
      delete process.env.TMPDIR;
    } else {
      process.env.TMPDIR = previous;
    }

    rmSync(dir, { recursive: true, force: true });
  });
};
