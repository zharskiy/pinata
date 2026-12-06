import { execFileSync } from "node:child_process";
import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { tarOf } from "../../shared/index.ts";
import { tempDir } from "../support/temp-dir.ts";

const HOST_TAR = "/usr/bin/tar";

const LONG_NAME = `${"nested-folder-with-a-long-name/".repeat(4)}entrypoint.sh`;

const LONG_FOLDER = LONG_NAME.split("/").slice(0, -1).join("/");

const context = {
  files: {
    Dockerfile: "FROM scratch\nCOPY entrypoint.sh /\n",
    "entrypoint.sh": '#!/bin/sh\nexec "$@"\n',
    "proxy-ca/proxy-0123abcd.crt": "-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n\n",
    [LONG_NAME]: "x".repeat(1500),
    "empty.txt": "",
  },
  folders: ["extra-ca", "proxy-ca", LONG_FOLDER],
};

const extracted = async (archive: Buffer) => {
  const into = tempDir("tar");

  execFileSync(HOST_TAR, ["-x", "-p", "-f", "-", "-C", into], { input: archive });

  const entries = await readdir(into, { recursive: true, withFileTypes: true });

  return Promise.all(
    entries
      .map((entry) => join(entry.parentPath, entry.name))
      .sort()
      .map(async (path) => {
        const stats = await stat(path);
        const text = stats.isFile() ? await readFile(path, "utf8") : undefined;

        return { name: relative(into, path), mode: stats.mode & 0o777, folder: stats.isDirectory(), text };
      }),
  );
};

const folderEntry = (name: string) => ({ name, mode: 0o755, folder: true, text: undefined });

describe("tarOf", () => {
  it("extracts to the given files and folders with their contents and fixed modes", async () => {
    const files = Object.entries(context.files).map(([name, text]) => ({
      name,
      mode: 0o644,
      folder: false,
      text,
    }));
    const longFolders = LONG_NAME.split("/")
      .slice(0, -1)
      .map((_, index, parts) => folderEntry(parts.slice(0, index + 1).join("/")));
    const expected = [...files, ...longFolders, folderEntry("extra-ca"), folderEntry("proxy-ca")].sort(
      (first, second) => (first.name < second.name ? -1 : 1),
    );

    expect(await extracted(tarOf(context))).toEqual(expected);
  });

  it("writes the same bytes for the same files in any order", () => {
    const reversed = Object.fromEntries(Object.entries(context.files).reverse());

    expect(tarOf({ files: reversed, folders: [...context.folders].reverse() }).equals(tarOf(context))).toBe(
      true,
    );
  });

  it("dates entries at the epoch so the bytes do not depend on when they were built", () => {
    expect(tarOf(context).subarray(136, 147).toString("ascii")).toBe("0".repeat(11));
  });
});
