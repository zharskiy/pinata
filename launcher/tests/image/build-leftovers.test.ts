import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { removeBuildLeftovers } from "../../image/index.ts";
import { stateLayout, withFileLock } from "../../shared/index.ts";
import { exists, tempDir } from "../support/temp-dir.ts";

const plantLeftover = async (stateDir: string) => {
  const context = join(stateDir, "build", "build-0123abcd");

  await mkdir(context, { recursive: true });

  await writeFile(`${context}.tar`, "partial");

  return context;
};

describe("removeBuildLeftovers", () => {
  it("removes what an interrupted build of an older release left in the state dir", async () => {
    const stateDir = tempDir("leftovers-state");
    const context = await plantLeftover(stateDir);

    await removeBuildLeftovers(stateDir);

    expect(await exists(context)).toBe(false);
    expect(await exists(join(stateDir, "build"))).toBe(false);
  });

  it("leaves them while an image build holds the build lock", async () => {
    const stateDir = tempDir("leftovers-busy");
    const context = await plantLeftover(stateDir);

    await withFileLock(stateLayout(stateDir).buildLock, () => removeBuildLeftovers(stateDir));

    expect(await exists(context)).toBe(true);
  });
});
