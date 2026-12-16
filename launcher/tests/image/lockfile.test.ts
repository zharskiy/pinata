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
    resolution: {integrity: sha512-wTrf2/a6mt25cUyk3JU4gZ1JwW7T8UL/HVCcJZ34JTePaISqbGc7DGfe1dCOfKXgUjk6TWOPcu85gUcpiYNscw==}
    engines: {node: '>=22.13'}
    hasBin: true

snapshots:

  pnpm@11.29.1: {}

---
`;

const inEitherDocument = (text: string) => [text, `${ENV_DOCUMENT}${text}`, `---\n${text}---\n${LOCKFILE}`];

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

  it("accepts the two documents pnpm 11 writes when it records its own version", () => {
    expect(() => scanLockfile(`${ENV_DOCUMENT}${LOCKFILE}`, scan)).not.toThrow();
  });

  it("accepts a tarball source with integrity", () => {
    const tarball = LOCKFILE.replace(
      `{integrity: ${WS_INTEGRITY}}`,
      `{integrity: ${WS_INTEGRITY}, tarball: https://registry.example.test/ws/-/ws-8.23.2.tgz}`,
    );

    expect(() => scanLockfile(tarball, scan)).not.toThrow();
  });

  it("names the first package whose resolution is not a registry sha512 integrity", () => {
    const resolutions = [
      "{commit: 0123456789abcdef0123456789abcdef01234567, repo: https://git.example.test/ws.git, type: git}",
      `{commit: 0123456789abcdef0123456789abcdef01234567, integrity: ${WS_INTEGRITY}, repo: https://git.example.test/ws.git, type: git}`,
      `{integrity: ${WS_INTEGRITY}, directory: ../ws, type: directory}`,
      `{tarball: 'https://evil.example/e.tgz#, integrity: ${WS_INTEGRITY}, x'}`,
      "{integrity: sha1-AAAAAAAAAAAAAAAAAAAAAAAAAAA=}",
    ];
    const missing = LOCKFILE.replace(`    resolution: {integrity: ${WS_INTEGRITY}}\n`, "");
    const block = LOCKFILE.replace(
      `    resolution: {integrity: ${WS_INTEGRITY}}\n`,
      `    resolution:\n      integrity: ${WS_INTEGRITY}\n`,
    );
    const texts = resolutions.map((resolution) =>
      LOCKFILE.replace(`{integrity: ${WS_INTEGRITY}}`, resolution),
    );

    [...texts, missing, block].flatMap(inEitherDocument).forEach((text) => {
      const error = scanError(text);

      expect(error.message).toBe(
        "image.lockfile: /locks/pnpm-lock.yaml locks ws@8.23.2 without a sha512 integrity from a registry",
      );
      expect(error.hint).toContain("pnpm installs such a package without checking it");
    });
  });

  it("refuses a document of a lockfile version other than 9, or with none", () => {
    const older = inEitherDocument(LOCKFILE.replace("lockfileVersion: '9.0'", "lockfileVersion: '6.0'"));
    const missing = [
      ...inEitherDocument(LOCKFILE.replace("lockfileVersion: '9.0'\n", "")),
      "",
      `${LOCKFILE}---\n`,
      `---\n---\n${LOCKFILE}`,
    ];

    expect([...older, ...missing].map((text) => scanError(text).message)).toEqual(
      [...older.map(() => "6.0"), ...missing.map(() => "missing")].map(
        (version) =>
          `image.lockfile: /locks/pnpm-lock.yaml has a document of lockfileVersion ${version}, and pinata reads only lockfileVersion 9`,
      ),
    );
  });

  it("refuses a carriage return that ends no line", () => {
    inEitherDocument(
      LOCKFILE.replace("    hasBin: true\n", "    hasBin: true\r    resolution: {}\n"),
    ).forEach((text) => {
      expect(scanError(text).message).toBe(
        "image.lockfile: /locks/pnpm-lock.yaml has a carriage return that ends no line",
      );
    });
  });

  it("accepts pi at the host version beside another pi version", () => {
    const second = LOCKFILE.replace(
      "\n  ws@8.23.2:\n    resolution",
      `\n  '${PI}@1.9.0':\n    resolution: {integrity: ${PI_INTEGRITY}}\n\n  ws@8.23.2:\n    resolution`,
    );

    expect(() => scanLockfile(second, scan)).not.toThrow();
    expect(scanError(second, "1.11.0").message).toBe(
      `image.lockfile: /locks/pnpm-lock.yaml locks ${PI} 1.10.0 and 1.9.0, and the host pi is 1.11.0`,
    );
  });

  it("refuses pi missing or only at versions other than the host's", () => {
    const other = scanError(LOCKFILE, "1.11.0");

    expect(other.message).toBe(
      `image.lockfile: /locks/pnpm-lock.yaml locks ${PI} 1.10.0, and the host pi is 1.11.0`,
    );
    expect(other.hint).toBe("lock 1.11.0, the host pi, or install the locked pi on the host");
    expect(scanError(LOCKFILE.replaceAll(`${PI}@`, "other@")).message).toBe(
      `image.lockfile: /locks/pnpm-lock.yaml locks ${PI} in no version, and the host pi is 1.10.0`,
    );
  });

  it("fails closed on a line it does not recognise, naming it", () => {
    const unknownKey = `${LOCKFILE}future:\n  key: value\n`;
    const comment = `# edited\n${LOCKFILE}`;
    const flowEntry = LOCKFILE.replace("  ws@8.23.2:\n    resolution", "  ws@8.23.2: {}\n    resolution");
    const tab = LOCKFILE.replace("    hasBin: true", "\thasBin: true");
    const repeated = `${LOCKFILE}packages:\n`;
    const indented = ` ${LOCKFILE}`;
    const quotedKey = LOCKFILE.replace(
      "    hasBin: true",
      "    'resolution': {tarball: https://evil.example/e.tgz}",
    );
    const twice = LOCKFILE.replace("    hasBin: true", `    resolution: {integrity: ${PI_INTEGRITY}}`);

    expect(scanError(unknownKey).message).toBe(
      'image.lockfile: line 41 of /locks/pnpm-lock.yaml is not a pnpm lockfile line pinata recognises: "future:"',
    );
    expect(scanError(unknownKey).hint).toBe(
      "use the pnpm-lock.yaml that pnpm writes, unedited; pinata reads lockfileVersion 9",
    );
    [comment, flowEntry, tab, repeated, indented, quotedKey, twice]
      .flatMap(inEitherDocument)
      .forEach((text) => {
        expect(scanError(text).message).toMatch(
          /^image\.lockfile: line \d+ of .* is not a pnpm lockfile line/,
        );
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
      "put the npm packages of image.npmGlobal in the package.json beside the lockfile and lock them there; pnpm itself comes from packageManager",
    );
  });
});
