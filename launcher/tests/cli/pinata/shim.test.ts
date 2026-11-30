import { spawnSync } from "node:child_process";
import { chmod } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { shimScript } from "../../../cli/pinata/shim.ts";
import { tempDir, writeText } from "../../support/temp-dir.ts";

const writeEchoing = async (path: string, name: string) => {
  await writeText(path, `#!/bin/sh\nprintf '%s\\n' ${name} "$@"\n`);

  await chmod(path, 0o755);
};

const setUp = async () => {
  const dir = await tempDir("shim");
  const target = join(dir, "it's a home", "launcher", "bin", "pi.js");
  const shim = join(dir, "bin", "pi");
  const decoy = join(dir, "decoy");

  await writeText(shim, shimScript(target));

  await writeEchoing(join(decoy, "pi"), "decoy");

  const run = () => spawnSync("/bin/sh", [shim, "a b", "'c'"], { env: { PATH: decoy }, encoding: "utf8" });

  return { target, run };
};

describe("pinata's pi script", () => {
  it("starts the recorded launcher, quoted, with the arguments as given", async () => {
    const { target, run } = await setUp();

    await writeEchoing(target, "recorded");

    expect(run().stdout).toBe("recorded\na b\n'c'\n");
  });

  it("stops with a pinata message and never runs another pi on PATH when the launcher is gone", async () => {
    const { target, run } = await setUp();
    const result = run();

    expect(result.status).toBe(127);
    expect(result.stdout).toBe("");
    expect(result.stderr).toBe(
      [
        `pinata: ${target} is gone, so pi did not start`,
        "  hint: install @zharskiy/pinata globally under the Node version you use now if it is not there yet, then run pinata install",
        "",
      ].join("\n"),
    );
  });
});
