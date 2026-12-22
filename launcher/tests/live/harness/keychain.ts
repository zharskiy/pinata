import { X509Certificate } from "node:crypto";
import { chmod, writeFile } from "node:fs/promises";
import { join } from "node:path";

const LISTING = ["find-certificate", "-a", "-p", "login.keychain"];

const shim = (pemFile: string) =>
  [
    "#!/bin/sh",
    `if [ "$#" -eq ${LISTING.length} ] && ${LISTING.map((arg, index) => `[ "$${index + 1}" = '${arg}' ]`).join(" && ")}; then`,
    `  exec cat '${pemFile}'`,
    "fi",
    'exec /usr/bin/security "$@"',
    "",
  ].join("\n");

export const pinOf = (pem: string) => ({ sha256: new X509Certificate(pem).fingerprint256 });

export const fakeLoginKeychain = async (root: string, pems: string[]) => {
  const pemFile = join(root, "login-keychain.pem");
  const security = join(root, "bin", "security");

  await writeFile(pemFile, pems.map((pem) => `${pem.trim()}\n`).join(""));

  await writeFile(security, shim(pemFile));

  await chmod(security, 0o755);
};
