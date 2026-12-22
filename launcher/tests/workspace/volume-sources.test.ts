import { mkdir, realpath, symlink } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { hostVolumeSources } from "../../workspace/index.ts";
import { tempDir } from "../support/temp-dir.ts";

const createHome = async () => {
  const base = await realpath(tempDir("volume-sources"));
  const home = join(base, "home");
  const env = {
    PI_CODING_AGENT_DIR: join(home, ".pi", "agent"),
    PINATA_STATE_DIR: join(base, "state"),
    PINATA_USER_CONFIG: join(base, "config", "config.json"),
  };

  await Promise.all(
    [
      join(base, "data", "ref"),
      join(base, "work", "repo", "src"),
      join(home, ".m2", "repository"),
      join(home, ".ssh"),
      env.PINATA_STATE_DIR,
    ].map((dir) => mkdir(dir, { recursive: true })),
  );

  return { base, home, context: { home, env, roots: [join(base, "work", "repo")] } };
};

const entry = (source: string) => ({ target: "/srv/x", source });

describe("hostVolumeSources", () => {
  it("resolves ~ and links of each entry with a source, keeping its index", async () => {
    const { base, home, context } = await createHome();

    await symlink(join(base, "data", "ref"), join(base, "link"));

    expect(
      hostVolumeSources(["~/.npm", entry(join(base, "link")), entry("~/.m2/repository")], context),
    ).toEqual([
      {
        index: 1,
        written: join(base, "link"),
        requested: join(base, "link"),
        source: join(base, "data", "ref"),
      },
      {
        index: 2,
        written: "~/.m2/repository",
        requested: join(home, ".m2", "repository"),
        source: join(home, ".m2", "repository"),
      },
    ]);
  });

  it("refuses the home itself and a protected folder, naming the key", async () => {
    const { context } = await createHome();

    expect(() => hostVolumeSources([entry("~")], context)).toThrow("mounts.volumes[0].source");
    expect(() => hostVolumeSources([entry("~/.ssh")], context)).toThrow("mounts.volumes[0].source");
  });

  it("refuses a source inside the workspace root, one that holds it, and a link into it", async () => {
    const { base, context } = await createHome();
    const repo = join(base, "work", "repo");

    await symlink(join(repo, "src"), join(base, "into-repo"));

    expect(() => hostVolumeSources([entry(join(repo, "src"))], context)).toThrow(
      `config: mounts.volumes[0].source: ${join(repo, "src")} overlaps ${repo}, which the sandbox already mounts`,
    );
    expect(() => hostVolumeSources([entry(join(base, "work"))], context)).toThrow(
      `config: mounts.volumes[0].source: ${join(base, "work")} overlaps ${repo}`,
    );
    expect(() =>
      hostVolumeSources([entry(join(base, "data", "ref")), entry(join(base, "into-repo"))], context),
    ).toThrow("config: mounts.volumes[1].source");
  });

  it("compares a workspace root by its real path", async () => {
    const { base, context } = await createHome();

    await symlink(join(base, "data"), join(base, "data-link"));

    expect(() =>
      hostVolumeSources([entry(join(base, "data", "ref"))], { ...context, roots: [join(base, "data-link")] }),
    ).toThrow(`overlaps ${join(base, "data")}`);
  });
});
