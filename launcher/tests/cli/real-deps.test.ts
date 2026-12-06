import { mkdir, realpath, symlink } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { pathsOf } from "../../cli/core/deps.ts";
import { janitorCommand } from "../../cli/real-deps.ts";
import { installIdOf } from "../../engine/index.ts";
import { tempDir } from "../support/temp-dir.ts";

const linkedRoot = async () => {
  const root = await realpath(tempDir("janitor-env"));
  const real = join(root, "real");
  const linked = join(root, "linked");

  await mkdir(real, { recursive: true });

  await symlink(real, linked);

  return linked;
};

const stateOf = (env: NodeJS.ProcessEnv, home: string) => {
  const { stateDir } = pathsOf({ env, home });

  return { stateDir, install: installIdOf(stateDir) };
};

const janitorEnv = (env: NodeJS.ProcessEnv, home: string) => ({
  PATH: env.PATH,
  HOME: env.HOME,
  ...janitorCommand(home, env)?.env,
});

describe("the janitor's command", () => {
  it.each([
    ["the agent dir behind a symlink", (linked: string) => ({ PI_CODING_AGENT_DIR: join(linked, "agent") })],
    ["the home behind a symlink", () => ({})],
    [
      "an explicit state dir behind a symlink",
      (linked: string) => ({ PINATA_STATE_DIR: join(linked, "state") }),
    ],
  ])("gives the janitor the CLI's state dir and install id with %s", async (_name, extra) => {
    const linked = await linkedRoot();
    const env = { PATH: "/usr/bin", HOME: linked, ...extra(linked) };

    expect(stateOf(janitorEnv(env, linked), linked)).toEqual(stateOf(env, linked));
  });

  it("starts no janitor when the agent dir is relative, since the daemon runs in another directory", () => {
    expect(janitorCommand("/home/someone", { PI_CODING_AGENT_DIR: "agent" })).toBeUndefined();
  });
});
