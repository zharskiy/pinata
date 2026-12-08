import { randomUUID } from "node:crypto";
import * as fsNamespace from "node:fs";
import fs, {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmdirSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { rmdir as rmdirPromise, rm as rmPromise } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { guardRecursiveRemovals, guardWorkingCopy } from "../removal-guard.ts";
import { TEMP_DIR_PREFIX } from "../stale-temp-dirs.ts";

type Removal = (path: string) => Promise<unknown>;

const RECURSIVE = { recursive: true, force: true };

const RMDIR_RECURSIVE = { recursive: true } as never;

const callback = (remove: (path: string, options: never, done: (error: Error | null) => void) => void) => {
  return (path: string) =>
    new Promise<void>((done, fail) => {
      remove(path, RECURSIVE as never, (error) => (error ? fail(error) : done()));
    });
};

const rmForms: Record<string, Removal> = {
  "named rmSync": async (path) => rmSync(path, RECURSIVE),
  "default fs.rmSync": async (path) => fs.rmSync(path, RECURSIVE),
  "namespace rmSync": async (path) => fsNamespace.rmSync(path, RECURSIVE),
  "fs.rm callback": callback(fs.rm as never),
  "fs/promises rm": (path) => rmPromise(path, RECURSIVE),
  "fs.promises.rm": (path) => fs.promises.rm(path, RECURSIVE),
};

const rmdirForms: Record<string, Removal> = {
  "named rmdirSync": async (path) => rmdirSync(path, RMDIR_RECURSIVE),
  "fs.rmdir callback": callback(fs.rmdir as never),
  "fs/promises rmdir": (path) => rmdirPromise(path, RMDIR_RECURSIVE),
};

const allForms = { ...rmForms, ...rmdirForms };

const promiseForms: Record<string, (path: string) => Promise<unknown>> = {
  "fs/promises rm": (path) => rmPromise(path, RECURSIVE),
  "fs.promises.rm": (path) => fs.promises.rm(path, RECURSIVE),
  "fs/promises rmdir": (path) => rmdirPromise(path, RMDIR_RECURSIVE),
  "fs.promises.rmdir": (path) => fs.promises.rmdir(path, RMDIR_RECURSIVE),
};

const refusal = (path: string) => `Refused a recursive removal of ${resolve(path)}`;

const absentRelative = () => `removal-guard-absent-${randomUUID()}`;

const absentBesideTemp = () => join(dirname(tmpdir()), `removal-guard-absent-${randomUUID()}`);

type Guard = typeof guardRecursiveRemovals;

const repoRoot = resolve(import.meta.dirname, "..", "..", "..");

const fakeModules = (guardModules: Guard = guardRecursiveRemovals) => {
  const removed: unknown[] = [];
  const record = (...args: unknown[]) => {
    removed.push(args[0]);
  };
  const sync = { rm: record, rmSync: record, rmdir: record, rmdirSync: record };
  const promises = { rm: record, rmdir: record };

  guardModules(sync, promises);

  const syncForms: Record<string, (path: string) => unknown> = {
    rm: (path) => sync.rm(path, RECURSIVE),
    rmSync: (path) => sync.rmSync(path, RECURSIVE),
    rmdir: (path) => sync.rmdir(path, RMDIR_RECURSIVE),
    rmdirSync: (path) => sync.rmdirSync(path, RMDIR_RECURSIVE),
  };
  const promiseForms: Record<string, (path: string) => unknown> = {
    "promises.rm": (path) => promises.rm(path, RECURSIVE),
    "promises.rmdir": (path) => promises.rmdir(path, RMDIR_RECURSIVE),
  };
  const forms = { ...syncForms, ...promiseForms };

  return { forms, promiseForms, removed, sync, syncForms };
};

type FakeForms = Pick<ReturnType<typeof fakeModules>, "promiseForms" | "syncForms">;

const expectRefused = async ({ promiseForms, syncForms }: FakeForms, path: string, reason: string) => {
  Object.values(syncForms).forEach((remove) => {
    expect(() => remove(path)).toThrow(reason);
  });

  await Promise.all(
    Object.values(promiseForms).map((remove) => expect(remove(path)).rejects.toThrow(reason)),
  );
};

describe("the recursive removal guard on node's fs", () => {
  it.each(Object.entries(allForms))("refuses %s outside the temp dir", async (_, remove) => {
    const relative = absentRelative();
    const outside = absentBesideTemp();

    await expect(async () => remove(relative)).rejects.toThrow(refusal(relative));
    await expect(async () => remove(outside)).rejects.toThrow(refusal(outside));
  });

  it.each(Object.entries(promiseForms))("rejects through %s instead of throwing", async (_, remove) => {
    const relative = absentRelative();
    const removal = remove(relative);

    await expect(removal).rejects.toThrow(refusal(relative));
  });

  it.each(Object.entries(rmForms))("lets %s remove a folder made by mkdtemp", async (_, remove) => {
    const dir = mkdtempSync(join(tmpdir(), `${TEMP_DIR_PREFIX}removal-guard-`));

    await remove(dir);

    expect(existsSync(dir)).toBe(false);
  });

  it("refuses a call made through a mocked node:fs's actual functions", async () => {
    vi.doMock("node:fs", async (original) => {
      const actual = await original<typeof import("node:fs")>();

      return { ...actual, rmSync: vi.fn(actual.rmSync) };
    });

    const mocked = await import("node:fs");
    const relative = absentRelative();

    expect(vi.isMockFunction(mocked.rmSync)).toBe(true);
    expect(() => mocked.rmSync(relative, RECURSIVE)).toThrow(refusal(relative));

    vi.doUnmock("node:fs");
  });
});

describe("guardRecursiveRemovals", () => {
  const temp = realpathSync(tmpdir());
  const refused = {
    "the cwd": process.cwd(),
    ".": ".",
    "a relative path": "src",
    "the temp dir": tmpdir(),
    "the real temp dir": temp,
    "an ancestor of the temp dir": dirname(temp),
    "the root": "/",
  };

  it.each(Object.entries(refused))("refuses every form for %s", async (_, path) => {
    const modules = fakeModules();

    await expectRefused(modules, path, "Refused a recursive removal");

    expect(modules.removed).toEqual([]);
  });

  it("passes a folder made by mkdtemp through every form", () => {
    const dir = mkdtempSync(join(tmpdir(), `${TEMP_DIR_PREFIX}removal-guard-`));
    const { forms, removed } = fakeModules();

    Object.values(forms).forEach((remove) => {
      remove(dir);
    });

    rmdirSync(dir);

    expect(removed).toEqual(Object.keys(forms).map(() => dir));
  });

  it("leaves non-recursive removals alone", () => {
    const { removed, sync } = fakeModules();

    sync.rmSync(".");

    expect(removed).toEqual(["."]);
  });
});

const tempLink = (target: string) => {
  const parent = mkdtempSync(join(tmpdir(), `${TEMP_DIR_PREFIX}removal-guard-`));
  const link = join(parent, "link");

  onTestFinished(() => {
    rmSync(parent, RECURSIVE);
  });

  symlinkSync(target, link);

  return link;
};

const pathOf = (entry: string | (() => string)) => (typeof entry === "string" ? entry : entry());

const guardsWithTemp = async (temp: string) => {
  vi.stubEnv("TMPDIR", temp);

  vi.resetModules();

  const guards = await import("../removal-guard.ts");

  vi.unstubAllEnvs();

  return guards;
};

const throughGuard = (guardModules: Guard) => {
  const removeForReal = (...args: Parameters<typeof rmSync>) => rmSync(...args);
  const sync = { rm: removeForReal, rmSync: removeForReal, rmdir: removeForReal, rmdirSync: removeForReal };

  guardModules(sync, { rm: removeForReal, rmdir: removeForReal });

  return sync.rmSync;
};

describe("a recursive removal through a symlink", () => {
  const outsideTemp = dirname(realpathSync(tmpdir()));

  it.each(["/", "/."])("refuses a link to a folder outside the temp dir written with %s", async (ending) => {
    const link = tempLink(outsideTemp);
    const modules = fakeModules();

    await expectRefused(modules, `${link}${ending}`, "Refused a recursive removal");

    expect(modules.removed).toEqual([]);
  });

  it("passes a link to a folder outside the temp dir written without an ending, which removes only the link", () => {
    const link = tempLink(outsideTemp);
    const { forms, removed } = fakeModules();

    Object.values(forms).forEach((remove) => {
      remove(link);
    });

    expect(removed).toEqual(Object.keys(forms).map(() => link));
  });

  it("refuses a parent reached through a link", () => {
    const link = tempLink(outsideTemp);
    const { forms, removed } = fakeModules();

    expect(() => forms.rmSync(join(link, "..", "absent"))).not.toThrow();
    expect(() => forms.rmSync(`${link}/../absent`)).toThrow("Refused a recursive removal");
    expect(removed).toEqual([join(link, "..", "absent")]);
  });

  it("follows a real link with a trailing separator to its target and removes a plain one as a link", async () => {
    const temp = mkdtempSync(join(tmpdir(), `${TEMP_DIR_PREFIX}removal-guard-temp-`));
    const target = mkdtempSync(join(tmpdir(), `${TEMP_DIR_PREFIX}removal-guard-target-`));
    const link = join(temp, "link");

    onTestFinished(() => {
      rmSync(temp, RECURSIVE);

      rmSync(target, RECURSIVE);
    });

    symlinkSync(target, link);

    const remove = throughGuard((await guardsWithTemp(temp)).guardRecursiveRemovals);

    expect(() => remove(`${link}/`, RECURSIVE)).toThrow(refusal(link));
    expect(existsSync(target)).toBe(true);

    remove(link, RECURSIVE);

    expect(() => lstatSync(link)).toThrow();
    expect(existsSync(target)).toBe(true);
  });
});

const upperCased = (path: string) => join(dirname(path), basename(path).toUpperCase());

const tempIsCaseInsensitive = (() => {
  const probe = mkdtempSync(join(tmpdir(), `${TEMP_DIR_PREFIX}removal-guard-case-`));
  const insensitive = existsSync(upperCased(probe));

  rmdirSync(probe);

  return insensitive;
})();

const guardsWithCwd = async (cwd: string) => {
  vi.spyOn(process, "cwd").mockReturnValue(cwd);

  vi.resetModules();

  return import("../removal-guard.ts");
};

describe("the working copy rule", () => {
  it.runIf(tempIsCaseInsensitive)(
    "refuses the working copy named in another letter case on a case-insensitive volume",
    async () => {
      const standIn = mkdtempSync(join(tmpdir(), `${TEMP_DIR_PREFIX}removal-guard-repo-`));

      onTestFinished(() => {
        vi.restoreAllMocks();

        rmSync(standIn, RECURSIVE);
      });

      mkdirSync(join(standIn, ".git"));

      const { guardWorkingCopy: guardStandIn } = await guardsWithCwd(standIn);
      const modules = fakeModules(guardStandIn);

      await expectRefused(modules, upperCased(standIn), "it holds the working copy");

      expect(modules.removed).toEqual([]);
    },
  );

  const refused = {
    "the cwd": process.cwd(),
    ".": ".",
    "..": "..",
    "the repo root": repoRoot,
    "the repo root with a trailing separator": `${repoRoot}/`,
    "a folder holding the repo": dirname(repoRoot),
    "the root": "/",
    "a temp link to the repo root with a trailing separator": () => `${tempLink(repoRoot)}/`,
  };
  const passed = {
    "a folder inside the repo": join(repoRoot, "node_modules", `absent-${randomUUID()}`),
    "a folder beside the repo": join(dirname(repoRoot), `absent-${randomUUID()}`),
    "a live cache folder": join(homedir(), ".cache", "pinata-live", `absent-${randomUUID()}`),
    "a temp folder": join(tmpdir(), `absent-${randomUUID()}`),
    "a temp link to the repo root": () => tempLink(repoRoot),
  };

  it.each(Object.entries(refused))("refuses every form for %s", async (_, entry) => {
    const path = pathOf(entry);
    const modules = fakeModules(guardWorkingCopy);

    await expectRefused(modules, path, "it holds the working copy");

    expect(modules.removed).toEqual([]);
  });

  it.each(Object.entries(passed))("passes every form for %s", (_, entry) => {
    const path = pathOf(entry);
    const { forms, removed } = fakeModules(guardWorkingCopy);

    Object.values(forms).forEach((remove) => {
      remove(path);
    });

    expect(removed).toEqual(Object.keys(forms).map(() => path));
  });

  it("wins over a temp dir that holds the repo", async () => {
    const { guardRecursiveRemovals: guardWithRepoInTemp } = await guardsWithTemp(dirname(repoRoot));
    const { forms, removed } = fakeModules(guardWithRepoInTemp);
    const beside = join(dirname(repoRoot), `absent-${randomUUID()}`);

    [repoRoot, process.cwd(), join(repoRoot, ".")].forEach((path) => {
      expect(() => forms.rmSync(path)).toThrow("it holds the working copy");
    });

    forms.rmSync(beside);

    expect(removed).toEqual([beside]);
  });
});
