import { mkdir, realpath, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { repoHash, writeRepoRecord } from "../../shared/index.ts";
import { hostLinkGuard, sandboxWriteRootOf, sandboxWriteRoots } from "../../workspace/index.ts";
import { tempDir } from "../support/temp-dir.ts";

const setup = async () => {
  const base = await realpath(await tempDir("reach"));
  const work = join(base, "work");
  const elsewhere = join(base, "elsewhere", "old");
  const stateDir = join(base, "state");

  await mkdir(join(work, "a"), { recursive: true });
  await mkdir(elsewhere, { recursive: true });

  await writeRepoRecord(stateDir, repoHash(elsewhere), elsewhere);

  return { home: join(base, "home"), env: {}, stateDir, work, elsewhere, base };
};

const sessionsOf = (home: string) => join(home, ".pi", "agent", "sessions");

const writable = async (path: string, context: Parameters<typeof sandboxWriteRoots>[0]) =>
  sandboxWriteRootOf(path, await sandboxWriteRoots(context)) !== undefined;

describe("sandbox reach", () => {
  it("answers by the workspace root and the folders a sandbox has run in", async () => {
    const { work, elsewhere, base, ...rest } = await setup();
    const context = { ...rest, workspaceRoot: work };

    expect(await sandboxWriteRoots(context)).toEqual([work, elsewhere, sessionsOf(rest.home)]);
    expect(await writable(join(work, "b", "ext.ts"), context)).toBe(true);
    expect(await writable(join(elsewhere, "x"), context)).toBe(true);
    expect(await writable(join(base, "other", "x"), context)).toBe(false);
  });

  it("keeps the root a sandbox mounted writable after the root changes or the config cannot be read", async () => {
    const { work, elsewhere, base, stateDir, ...rest } = await setup();
    const project = join(work, "a");
    const moved = join(base, "moved");

    await writeRepoRecord(stateDir, repoHash(project), project, work);

    const changed = await sandboxWriteRoots({ ...rest, stateDir, workspaceRoot: moved });
    const unreadable = await sandboxWriteRoots({ ...rest, stateDir });

    const sessions = sessionsOf(rest.home);

    expect(new Set(changed)).toEqual(new Set([moved, elsewhere, project, work, sessions]));
    expect(new Set(unreadable)).toEqual(new Set([elsewhere, project, work, sessions]));
    expect(await writable(join(work, "b", "ext.ts"), { ...rest, stateDir })).toBe(true);
  });

  it("falls back to the recorded folders without a usable workspace root", async () => {
    const { work, elsewhere, ...context } = await setup();

    const sessions = sessionsOf(context.home);

    expect(await sandboxWriteRoots(context)).toEqual([elsewhere, sessions]);
    expect(await sandboxWriteRoots({ ...context, workspaceRoot: context.home })).toEqual([
      elsewhere,
      sessions,
    ]);
    expect(await writable(join(work, "a"), context)).toBe(false);
  });

  it("counts the launch's mounted root and the host sessions dir as writable", async () => {
    const { work, elsewhere, base, ...context } = await setup();
    const mounted = join(base, "fresh");

    expect(await writable(join(mounted, "bin", "check"), context)).toBe(false);
    expect(await writable(join(mounted, "bin", "check"), { ...context, mountedRoot: mounted })).toBe(true);
    expect(await writable(join(sessionsOf(context.home), "--repo--", "x.sh"), context)).toBe(true);
  });

  it("answers by the lexical and the real path, through a linked agent dir and for a path not yet made", async () => {
    const { work, elsewhere, base, ...context } = await setup();
    const dotfiles = join(base, "dotfiles", "pi");
    const linkedRepo = join(base, "linked-repo");

    await mkdir(join(dotfiles, "agent", "sessions"), { recursive: true });

    await mkdir(context.home, { recursive: true });

    await symlink(dotfiles, join(context.home, ".pi"));

    await symlink(work, linkedRepo);

    const roots = await sandboxWriteRoots(context);
    const realSessions = join(dotfiles, "agent", "sessions");

    expect(sandboxWriteRootOf(join(realSessions, "--repo--", "check.sh"), roots)).toBe(realSessions);
    expect(sandboxWriteRootOf(join(sessionsOf(context.home), "--repo--", "check.sh"), roots)).toBe(
      realSessions,
    );
    expect(
      sandboxWriteRootOf(join(linkedRepo, "a"), await sandboxWriteRoots({ ...context, workspaceRoot: work })),
    ).toBe(work);
    expect(sandboxWriteRootOf(join(base, "dotfiles"), roots)).toBeUndefined();
  });

  it("matches a path not yet made that is spelled through a link no root is known by", async () => {
    const { work, elsewhere, base, ...context } = await setup();
    const dotfiles = join(base, "dotfiles", "pi");
    const alias = join(base, "alias");

    await mkdir(join(dotfiles, "agent", "sessions"), { recursive: true });

    await mkdir(context.home, { recursive: true });

    await symlink(dotfiles, join(context.home, ".pi"));

    await symlink(base, alias);

    const roots = await sandboxWriteRoots(context);
    const spelled = join(alias, "home", ".pi", "agent", "sessions", "new", "check.sh");

    expect(sandboxWriteRootOf(spelled, roots)).toBe(join(dotfiles, "agent", "sessions"));
  });

  it("matches a link inside a root written through the link form of the root, wherever the link points", async () => {
    const { work, elsewhere, base, ...context } = await setup();
    const dotfiles = join(base, "dotfiles", "pi");
    const outside = join(base, "outside", "check.sh");

    await mkdir(join(dotfiles, "agent", "sessions"), { recursive: true });

    await mkdir(join(base, "outside"), { recursive: true });

    await writeFile(outside, "");

    await mkdir(context.home, { recursive: true });

    await symlink(dotfiles, join(context.home, ".pi"));

    await symlink(outside, join(dotfiles, "agent", "sessions", "check.sh"));

    const roots = await sandboxWriteRoots(context);

    expect(sandboxWriteRootOf(join(sessionsOf(context.home), "check.sh"), roots)).toBe(
      sessionsOf(context.home),
    );
  });

  it("refuses host links into or above a folder a sandbox can write, and link targets in protected paths", async () => {
    const { work, elsewhere, base, ...context } = await setup();
    const mounted = join(base, "mounted");
    const guard = await hostLinkGuard({ ...context, workspaceRoot: work }, mounted);

    expect(guard.writable(join(mounted, "x"))).toBe(`it lies in ${mounted}, which a sandbox can write`);
    expect(guard.writable(join(elsewhere, "x"))).toBe(`it lies in ${elsewhere}, which a sandbox can write`);
    expect(guard.writable(join(base, "elsewhere"))).toBe(`it holds ${elsewhere}, which a sandbox can write`);
    expect(guard.writable(join(base, "other"))).toBeUndefined();
    expect(guard.link(join(base, "other"))).toBeUndefined();
    expect(guard.link(join(context.home, ".ssh", "id_ed25519"))).toBe("it is inside ~/.ssh");
    expect(guard.writable(join(context.home, ".ssh", "id_ed25519"))).toBeUndefined();
  });

  it("refuses host links into or above a linked host sessions dir", async () => {
    const { work, elsewhere, base, ...context } = await setup();
    const data = join(base, "data", "pi-sessions");

    await mkdir(data, { recursive: true });

    await mkdir(join(context.home, ".pi", "agent"), { recursive: true });

    await symlink(data, join(context.home, ".pi", "agent", "sessions"));

    const guard = await hostLinkGuard(context, work);

    expect(guard.link(join(data, "x.jsonl"))).toBe(`it lies in ${data}, which a sandbox can write`);
    expect(guard.link(join(base, "data"))).toBe(`it holds ${data}, which a sandbox can write`);
  });
});
