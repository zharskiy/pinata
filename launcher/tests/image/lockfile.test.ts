import { chmod, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkPackageManager, lockFiles, scanLockfile } from "../../image/lockfile.ts";
import { LauncherError } from "../../shared/index.ts";
import { rejectionOf } from "../support/rejection.ts";
import { tempDir } from "../support/temp-dir.ts";

const PI = "@earendil-works/pi-coding-agent";

const PI_INTEGRITY =
  "sha512-9300XHCA+1ZeRH8QeDhA2JVKhDhRAtyUZ5/goIzDMy0dfmNH+K4/wtLZczrSy10KyULW3c2a6E8XLmHqr6rArg==";

const WS_INTEGRITY =
  "sha512-k8Zc7HsqpROHbKpQHKLrwhmxCjtQjinQaM0+9KTmMvwl+kKvLKS3DZWvJYcBVcc1bRX0lo9T0zgVwmmclQ9V7g==";

const PNPM_HASH =
  "d3f54fd81d194586d220d5aeb3989e627aa3cd0ad8a26162bae2a4a6e0a4178d5e99056d8d33f63034b0633da942c7f59f843baba3716a9837a826c9aaa01e4a";

const LOCKFILE = `lockfileVersion: '9.0'

settings:
  autoInstallPeers: true
  excludeLinksFromLockfile: false

importers:

  .:
    dependencies:
      '${PI}':
        specifier: 1.10.0
        version: 1.10.0(ws@8.23.2)
      ws:
        specifier: 8.23.2
        version: 8.23.2

packages:

  '${PI}@1.10.0':
    resolution: {integrity: ${PI_INTEGRITY}}
    engines: {node: '>=22.19.0'}
    hasBin: true

  ws@8.23.2:
    resolution: {integrity: ${WS_INTEGRITY}}
    engines: {node: '>=10.0.0'}
    peerDependencies:
      bufferutil: ^4.0.1
    peerDependenciesMeta:
      bufferutil:
        optional: true

snapshots:

  '${PI}@1.10.0(ws@8.23.2)':
    dependencies:
      ws: 8.23.2

  ws@8.23.2: {}
`;

const ENV_DOCUMENT = `---
lockfileVersion: '9.0'

importers:

  .:
    configDependencies: {}
    packageManagerDependencies:
      pnpm:
        specifier: 11.29.1
        version: 11.29.1

packages:

  pnpm@11.29.1:
    resolution: {integrity: ${WS_INTEGRITY}}
    hasBin: true

snapshots:

  pnpm@11.29.1: {}

---
`;

const MANIFEST = `${JSON.stringify({ private: true, packageManager: `pnpm@10.34.10+sha512.${PNPM_HASH}` })}\n`;

const scan = { path: "/locks/pnpm-lock.yaml", piVersion: "1.10.0" };

const scanError = (text: string, piVersion = "1.10.0") => {
  try {
    scanLockfile(text, { ...scan, piVersion });
  } catch (error) {
    expect(error).toBeInstanceOf(LauncherError);

    return error as LauncherError;
  }

  throw new Error("the scan passed");
};

const lockFolder = async (files: Record<string, string>) => {
  const folder = tempDir("lockfile");

  await Promise.all(Object.entries(files).map(([name, text]) => writeFile(join(folder, name), text)));

  return folder;
};

describe("scanLockfile", () => {
  it("accepts a lockfile pnpm wrote, with every package hashed and pi at the host version", () => {
    expect(() => scanLockfile(LOCKFILE, scan)).not.toThrow();
  });

  it("accepts the two-document lockfile newer pnpm writes, and a tarball source with integrity", () => {
    const tarball = LOCKFILE.replace(
      `{integrity: ${WS_INTEGRITY}}`,
      `{integrity: ${WS_INTEGRITY}, tarball: https://registry.example.test/ws/-/ws-8.23.2.tgz}`,
    );

    expect(() => scanLockfile(`${ENV_DOCUMENT}${tarball}`, scan)).not.toThrow();
  });

  it("names the first package without a sha512 integrity", () => {
    const git = LOCKFILE.replace(
      `{integrity: ${WS_INTEGRITY}}`,
      "{commit: 0123456789abcdef0123456789abcdef01234567, repo: https://git.example.test/ws.git, type: git}",
    );
    const sha1 = LOCKFILE.replace(
      `{integrity: ${WS_INTEGRITY}}`,
      "{integrity: sha1-AAAAAAAAAAAAAAAAAAAAAAAAAAA=}",
    );
    const missing = LOCKFILE.replace(`    resolution: {integrity: ${WS_INTEGRITY}}\n`, "");
    const block = LOCKFILE.replace(
      `    resolution: {integrity: ${WS_INTEGRITY}}\n`,
      `    resolution:\n      integrity: ${WS_INTEGRITY}\n`,
    );

    [git, sha1, missing, block].forEach((text) => {
      const error = scanError(text);

      expect(error.message).toBe(
        "image.lockfile: /locks/pnpm-lock.yaml has no sha512 integrity for ws@8.23.2",
      );
      expect(error.hint).toContain("pnpm installs a package that has no integrity without checking it");
    });
  });

  it("refuses a lockfile version other than 9", () => {
    const error = scanError(LOCKFILE.replace("lockfileVersion: '9.0'", "lockfileVersion: '6.0'"));

    expect(error.message).toBe(
      "image.lockfile: /locks/pnpm-lock.yaml has lockfileVersion 6.0, and pinata reads only lockfileVersion 9",
    );
    expect(scanError(LOCKFILE.replace("lockfileVersion: '9.0'\n", "")).message).toBe(
      "image.lockfile: /locks/pnpm-lock.yaml has a document without lockfileVersion",
    );
    expect(scanError("").message).toContain("without lockfileVersion");
  });

  it("refuses a lockfile without pi", () => {
    const without = scanError(LOCKFILE.replaceAll(`${PI}@`, "other@"));

    expect(without.message).toBe(
      `image.lockfile: /locks/pnpm-lock.yaml does not lock ${PI}; the host pi is 1.10.0`,
    );
    expect(without.hint).toBe(
      `add ${PI} 1.10.0 to the dependencies of the package.json beside it and run pnpm install`,
    );
  });

  it("refuses pi at a version other than the host's, or at two versions", () => {
    const other = scanError(LOCKFILE, "1.11.0");
    const second = LOCKFILE.replace(
      "\n  ws@8.23.2:\n    resolution",
      `\n  '${PI}@1.9.0':\n    resolution: {integrity: ${PI_INTEGRITY}}\n\n  ws@8.23.2:\n    resolution`,
    );

    expect(other.message).toBe(
      `image.lockfile: /locks/pnpm-lock.yaml locks ${PI} 1.10.0, and the host pi is 1.11.0`,
    );
    expect(other.hint).toBe(
      "lock exactly 1.11.0, the host pi, and only that version, or install the locked pi on the host",
    );
    expect(scanError(second).message).toBe(
      `image.lockfile: /locks/pnpm-lock.yaml locks ${PI} 1.10.0 and 1.9.0, and the host pi is 1.10.0`,
    );
  });

  it("fails closed on a line it does not recognise, naming it", () => {
    const unknownKey = `${LOCKFILE}future:\n  key: value\n`;
    const comment = `# edited\n${LOCKFILE}`;
    const flowEntry = LOCKFILE.replace("  ws@8.23.2:\n    resolution", "  ws@8.23.2: {}\n    resolution");
    const tab = LOCKFILE.replace("    hasBin: true", "\thasBin: true");
    const repeated = `${LOCKFILE}packages:\n`;
    const indented = ` ${LOCKFILE}`;

    expect(scanError(unknownKey).message).toBe(
      'image.lockfile: line 41 of /locks/pnpm-lock.yaml is not a pnpm lockfile line pinata recognises: "future:"',
    );
    expect(scanError(unknownKey).hint).toBe(
      "use the pnpm-lock.yaml that pnpm writes, unedited; pinata reads lockfileVersion 9",
    );
    [comment, flowEntry, tab, repeated, indented].forEach((text) => {
      expect(scanError(text).message).toMatch(/^image\.lockfile: line \d+ of .* is not a pnpm lockfile line/);
    });
  });
});

describe("checkPackageManager", () => {
  it("accepts pnpm pinned by version and sha512", () => {
    expect(() => checkPackageManager(MANIFEST, "/locks/package.json")).not.toThrow();
  });

  it("refuses a missing, unhashed or malformed packageManager and shows the form it needs", () => {
    const values = [
      {},
      { packageManager: "pnpm@10.34.10" },
      { packageManager: `pnpm@10.34.10+sha256.${PNPM_HASH.slice(0, 64)}` },
      { packageManager: `npm@11.0.0+sha512.${PNPM_HASH}` },
      { packageManager: `pnpm@^10+sha512.${PNPM_HASH}` },
      { packageManager: `pnpm@10.34.10+sha512.${PNPM_HASH}; rm -rf /` },
    ];

    [...values.map((value) => JSON.stringify(value)), "not json", "[]"].forEach((text) => {
      expect(() => checkPackageManager(text, "/locks/package.json")).toThrow(
        "image.lockfile: /locks/package.json needs packageManager of the form pnpm@<x.y.z>+sha512.<128 hex digits>",
      );
    });
  });
});

describe("lockFiles", () => {
  it("adds nothing when image.lockfile is not set", async () => {
    expect(await lockFiles({}, undefined, "1.10.0")).toEqual({});
  });

  it("puts the lockfile, its package.json and its pnpm-workspace.yaml under lock/ and leaves .npmrc out", async () => {
    const folder = await lockFolder({
      "pnpm-lock.yaml": LOCKFILE,
      "package.json": MANIFEST,
      "pnpm-workspace.yaml": "onlyBuiltDependencies: []\n",
      ".npmrc": "//registry.example.test/:_authToken=secret\n",
    });

    expect(await lockFiles({ lockfile: join(folder, "pnpm-lock.yaml") }, undefined, "1.10.0")).toEqual({
      "lock/pnpm-lock.yaml": LOCKFILE,
      "lock/package.json": MANIFEST,
      "lock/pnpm-workspace.yaml": "onlyBuiltDependencies: []\n",
    });
  });

  it("reads a ~/ path from the home, without pnpm-workspace.yaml when there is none", async () => {
    const home = tempDir("lockfile-home");

    await mkdir(join(home, "locks"));
    await writeFile(join(home, "locks", "pnpm-lock.yaml"), LOCKFILE);
    await writeFile(join(home, "locks", "package.json"), MANIFEST);

    expect(Object.keys(await lockFiles({ lockfile: "~/locks/pnpm-lock.yaml" }, home, "1.10.0"))).toEqual([
      "lock/pnpm-lock.yaml",
      "lock/package.json",
    ]);
  });

  it("fails with the path when the lockfile or its package.json cannot be read", async () => {
    const empty = tempDir("lockfile-empty");
    const lockOnly = await lockFolder({ "pnpm-lock.yaml": LOCKFILE });
    const unreadable = await lockFolder({ "pnpm-lock.yaml": LOCKFILE, "package.json": MANIFEST });

    await chmod(join(unreadable, "pnpm-lock.yaml"), 0o000);

    await expect(lockFiles({ lockfile: join(empty, "pnpm-lock.yaml") }, undefined, "1.10.0")).rejects.toThrow(
      `image.lockfile: cannot read ${join(empty, "pnpm-lock.yaml")}: ENOENT`,
    );
    await expect(
      lockFiles({ lockfile: join(lockOnly, "pnpm-lock.yaml") }, undefined, "1.10.0"),
    ).rejects.toThrow(`image.lockfile: cannot read ${join(lockOnly, "package.json")}: ENOENT`);
    expect(
      (await rejectionOf(lockFiles({ lockfile: join(unreadable, "pnpm-lock.yaml") }, undefined, "1.10.0")))
        ?.message,
    ).toMatch(/^image\.lockfile: cannot read .*pnpm-lock\.yaml: EACCES/);
  });

  it("refuses image.npmGlobal beside image.lockfile, whose package.json holds those packages", async () => {
    const folder = await lockFolder({ "pnpm-lock.yaml": LOCKFILE, "package.json": MANIFEST });
    const error = await rejectionOf(
      lockFiles({ lockfile: join(folder, "pnpm-lock.yaml"), npmGlobal: ["tool@1.0.0"] }, undefined, "1.10.0"),
    );

    expect(error?.message).toBe("image.lockfile and image.npmGlobal cannot be combined");
    expect(error?.hint).toBe(
      "put the npm packages of image.npmGlobal in the package.json beside the lockfile and lock them there",
    );
  });

  it("checks the lockfile against the host pi before the build", async () => {
    const folder = await lockFolder({ "pnpm-lock.yaml": LOCKFILE, "package.json": MANIFEST });

    await expect(
      lockFiles({ lockfile: join(folder, "pnpm-lock.yaml") }, undefined, "1.11.0"),
    ).rejects.toThrow("and the host pi is 1.11.0");
  });
});
