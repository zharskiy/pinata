import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { deriveHostTools } from "../../hostpi/index.ts";
import { createFakeRunner, type FakeResponder } from "../support/fake-runner.ts";
import { tempDir, writeExecutable } from "./fixtures.ts";

interface Setup {
  respond?: FakeResponder;
  excludedRoots?: (home: string) => string[];
}

const derive = async (setup: Setup = {}) => {
  const home = tempDir("tools-home");
  const bin = join(home, "bin");

  await writeExecutable(join(bin, "git"));

  const fake = createFakeRunner((call) => setup.respond?.(call));
  const tools = await deriveHostTools({
    env: { PATH: `/nonexistent:${bin}` },
    runner: fake.runner,
    excludedRoots: setup.excludedRoots?.(home) ?? [],
  });

  return { bin, tools, calls: fake.calls };
};

describe("git identity", () => {
  it("reads the host user name and email with hooks and fsmonitor off", async () => {
    const { bin, tools, calls } = await derive({
      respond: () => ({ stdout: "user.name Max Z\nuser.email max@corp.test\n" }),
    });

    expect(tools.value.git).toEqual({ name: "Max Z", email: "max@corp.test" });
    expect(tools.notices).toEqual([]);
    expect(calls.map((call) => call.file)).toEqual([join(bin, "git")]);
    expect(calls[0]?.args.slice(0, 4)).toEqual([
      "-c",
      "core.fsmonitor=false",
      "-c",
      "core.hooksPath=/dev/null",
    ]);
  });

  it("never runs a git that lies inside the sandbox", async () => {
    const { tools, calls } = await derive({ excludedRoots: (home) => [join(home, "bin")] });

    expect(calls).toEqual([]);
    expect(tools.value.git).toEqual({});
  });

  it("skips git with a notice when it does not answer in time", async () => {
    const { bin, tools } = await derive({ respond: () => ({ code: 124, timedOut: true }) });

    expect(tools.value.git).toEqual({});
    expect(tools.notices).toEqual([
      `git: ${join(bin, "git")} config --global did not answer within 10 s on the host; skipped`,
    ]);
  });
});
