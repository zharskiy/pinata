import { mkdir, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { removeStateLeftovers } from "../../cli/core/state-leftovers.ts";
import { stateLayout } from "../../shared/index.ts";
import { exists, tempDir } from "../support/temp-dir.ts";

const HOUR_MS = 60 * 60 * 1000;

const DEAD_PID = 2 ** 22 + 4321;

const NOW = Date.now();

const state = { dir: "" };

beforeEach(() => {
  state.dir = tempDir("leftovers");
});

const aged = async (path: string, ageMs: number) => {
  const time = new Date(NOW - ageMs);

  await utimes(path, time, time);

  return path;
};

const file = async (path: string, ageMs: number) => {
  await mkdir(join(path, ".."), { recursive: true });

  await writeFile(path, "");

  return aged(path, ageMs);
};

const folder = async (path: string, ageMs: number) => {
  await mkdir(path, { recursive: true });

  await writeFile(join(path, "key.pem"), "");

  return aged(path, ageMs);
};

const present = (paths: string[]) => Promise.all(paths.map(exists));

describe("the removal of what a killed pinata left in the state dir", () => {
  it("removes temporary files and lock siblings once they are over an hour old, whoever wrote them", async () => {
    const layout = stateLayout(state.dir);
    const paths = await Promise.all([
      file(`${layout.gcRecord}.${process.pid}.0123abcd.tmp`, 2 * HOUR_MS),
      file(join(layout.repo("a".repeat(64)).directory, `repo.json.${DEAD_PID}.0123abcd.tmp`), 2 * HOUR_MS),
      file(`${layout.groundLock}.draft.${DEAD_PID}.0123abcd`, 2 * HOUR_MS),
      file(`${layout.caLock}.stale.${process.pid}.0123abcd`, 2 * HOUR_MS),
      file(`${layout.gcRecord}.${DEAD_PID}.0123abcd.tmp`, 0),
      file(`${layout.vmLock}.draft.${DEAD_PID}.0123abcd`, 0),
      file(join(layout.render, `auth.json.${DEAD_PID}.0123abcd.tmp`), 2 * HOUR_MS),
      file(`${layout.groundLock}.takeover`, 2 * HOUR_MS),
      file(layout.gcRecord, 2 * HOUR_MS),
    ]);

    await removeStateLeftovers(state.dir, NOW);

    expect(await present(paths)).toEqual([false, false, false, false, true, true, true, true, true]);
  });

  it("looks only in the folders pinata writes, never deeper", async () => {
    const layout = stateLayout(state.dir);
    const paths = await Promise.all([
      file(join(state.dir, "notes", `draft.md.${DEAD_PID}.0123abcd.tmp`), 2 * HOUR_MS),
      file(join(layout.repo("a".repeat(64)).directory, "nested", `x.${DEAD_PID}.0123abcd.tmp`), 2 * HOUR_MS),
      folder(join(state.dir, "notes", "mcp-login-old"), 25 * HOUR_MS),
    ]);

    await removeStateLeftovers(state.dir, NOW);

    expect(await present(paths)).toEqual([true, true, true]);
  });

  it("removes host-job folders over a day old and CA work folders over an hour old, and keeps fresher ones", async () => {
    const layout = stateLayout(state.dir);
    const paths = await Promise.all([
      folder(`${layout.mcpLoginDirPrefix}old`, 25 * HOUR_MS),
      folder(`${layout.caWorkPrefix}old`, 2 * HOUR_MS),
      folder(`${layout.caNewPrefix}old`, 2 * HOUR_MS),
      folder(`${layout.mcpLoginDirPrefix}running`, 2 * HOUR_MS),
      folder(`${layout.caWorkPrefix}fresh`, 60_000),
      folder(`${layout.caNewPrefix}fresh`, 60_000),
      file(layout.caKey, 2 * HOUR_MS),
      file(layout.mcpLogin, 25 * HOUR_MS),
    ]);

    await removeStateLeftovers(state.dir, NOW);

    expect(await present(paths)).toEqual([false, false, false, true, true, true, true, true]);
  });
});
