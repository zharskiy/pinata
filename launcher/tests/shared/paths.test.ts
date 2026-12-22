import { realpathSync } from "node:fs";
import { mkdir, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import {
  expandHome,
  launcherEntry,
  launcherPaths,
  realOrResolved,
  realOrResolvedSync,
} from "../../shared/index.ts";
import { tempDir } from "../support/temp-dir.ts";

const home = "/home/dev";

const sourceRoot = resolve(import.meta.dirname, "..", "..");

const compiledModule = pathToFileURL("/opt/pkg/launcher/dist/launcher/shared/paths.js").href;

describe("launcherPaths", () => {
  it("keeps the config and the state under pi's default agent dir", () => {
    expect(launcherPaths({ env: {}, home })).toEqual({
      stateDir: "/home/dev/.pi/agent/pinata/state",
      userConfigFile: "/home/dev/.pi/agent/pinata/config.json",
    });
  });

  it("lets the environment override every path", () => {
    const temp = realpathSync.native(tmpdir());
    const env = {
      PINATA_STATE_DIR: join(temp, "pinata-state"),
      PINATA_USER_CONFIG: "/tmp/user.json",
    };

    expect(launcherPaths({ env, home })).toEqual({
      stateDir: join(temp, "pinata-state"),
      userConfigFile: "/tmp/user.json",
    });
  });

  it("spells a state dir reached through a symlink like its target", async () => {
    const parent = tempDir("state");
    const stateDir = join(parent, "state");

    await mkdir(stateDir);

    await symlink(stateDir, join(parent, "alias"));

    expect(launcherPaths({ env: { PINATA_STATE_DIR: join(parent, "alias") }, home }).stateDir).toBe(
      realpathSync.native(stateDir),
    );
  });

  it("follows pi's agent dir for the config and the state", () => {
    const env = { PI_CODING_AGENT_DIR: "~/work/agent" };

    expect(launcherPaths({ env, home })).toMatchObject({
      stateDir: "/home/dev/work/agent/pinata/state",
      userConfigFile: "/home/dev/work/agent/pinata/config.json",
    });
  });
});

describe("expandHome", () => {
  it("expands ~ and ~/ and leaves other paths alone", () => {
    expect(expandHome("~", home)).toBe(home);
    expect(expandHome("~/work", home)).toBe("/home/dev/work");
    expect(expandHome("/opt/~/x", home)).toBe("/opt/~/x");
  });
});

describe("launcherEntry", () => {
  it("returns the source file when running from source", () => {
    expect(launcherEntry("proxy/daemon.ts")).toBe(join(sourceRoot, "proxy", "daemon.ts"));
  });

  it("returns the compiled file under dist when running compiled", () => {
    expect(launcherEntry("proxy/daemon.ts", compiledModule)).toBe(
      "/opt/pkg/launcher/dist/launcher/proxy/daemon.js",
    );
  });
});

describe("realOrResolved", () => {
  it("resolves symlinks of an existing path and falls back to the absolute path", async () => {
    const missing = join("relative", "missing-path");
    const real = realpathSync.native(tmpdir());

    expect(await realOrResolved(tmpdir())).toBe(real);
    expect(realOrResolvedSync(tmpdir())).toBe(real);
    expect(await realOrResolved(missing)).toBe(resolve(missing));
    expect(realOrResolvedSync(missing)).toBe(resolve(missing));
  });

  it("gives a missing path the real form of its nearest existing folder", async () => {
    const real = realpathSync.native(tmpdir());
    const missing = join(tmpdir(), "pinata-missing-parent", "child");

    expect(await realOrResolved(missing)).toBe(join(real, "pinata-missing-parent", "child"));
    expect(realOrResolvedSync(missing)).toBe(join(real, "pinata-missing-parent", "child"));
  });
});
