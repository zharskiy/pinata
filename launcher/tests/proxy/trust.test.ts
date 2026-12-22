import { execFile } from "node:child_process";
import { X509Certificate } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { beforeAll, describe, expect, it } from "vitest";
import { openLauncherCa } from "../../proxy/tls-ca.ts";
import { ensureTrustBundle, readMacosKeychains } from "../../proxy/trust.ts";
import { createProcessRunner } from "../../shared/index.ts";
import { argvOf, createScriptedRunner } from "../support/fake-runner.ts";
import { rejectionOf } from "../support/rejection.ts";
import { fileTempDir } from "../support/temp-dir.ts";

const state = { stateDir: "", corpPem: "", otherPem: "", launcherPem: "", leafPem: "", plainRootPem: "" };

const openssl = promisify(execFile);

const SYSTEM = "/Library/Keychains/System.keychain";

const LOGIN = "login.keychain";

const openCa = (stateDir: string) => openLauncherCa({ stateDir, runner: createProcessRunner() });

const count = (text: string) => (text.match(/BEGIN CERTIFICATE/g) ?? []).length;

const fingerprintOf = (pem: string) => new X509Certificate(pem).fingerprint256;

const keychains = (system: string, login: string) =>
  createScriptedRunner([
    { argv: ["security", "find-certificate", "-a", "-p", SYSTEM], result: { stdout: system } },
    { argv: ["security", "find-certificate", "-a", "-p", LOGIN], result: { stdout: login } },
  ]);

const plainSelfSigned = async (dir: string) => {
  const key = join(dir, "plain.key");
  const csr = join(dir, "plain.csr");
  const pem = join(dir, "plain.pem");

  await openssl("openssl", ["ecparam", "-name", "prime256v1", "-genkey", "-noout", "-out", key]);

  await openssl("openssl", ["req", "-new", "-key", key, "-subj", "/CN=Plain Root", "-out", csr]);

  await openssl("openssl", ["x509", "-req", "-in", csr, "-signkey", key, "-days", "2", "-out", pem]);

  return readFile(pem, "utf8");
};

beforeAll(async () => {
  state.stateDir = fileTempDir("trust");
  state.launcherPem = (await openCa(state.stateDir)).certPem;
  state.corpPem = (await openCa(join(state.stateDir, "corp"))).certPem;

  const other = await openCa(join(state.stateDir, "other"));

  state.otherPem = other.certPem;
  state.leafPem = (await other.ephemeralLeaf("llm.example.com")).cert;
  state.plainRootPem = await plainSelfSigned(state.stateDir);
}, 30_000);

describe("ensureTrustBundle", () => {
  it("finds sha256 entries in the System and login keychains and joins them with the launcher CA", async () => {
    const fake = keychains(`${state.leafPem}\n${state.corpPem}`, state.otherPem);
    const bundle = await ensureTrustBundle({
      stateDir: state.stateDir,
      runner: fake.runner,
      platform: "darwin",
      extraCa: [{ sha256: fingerprintOf(state.corpPem) }, { sha256: fingerprintOf(state.otherPem) }],
    });
    const pem = await readFile(bundle.extraPemPath, "utf8");

    expect(fake.calls.map(argvOf)).toEqual([
      ["security", "find-certificate", "-a", "-p", SYSTEM],
      ["security", "find-certificate", "-a", "-p", LOGIN],
    ]);
    expect(count(pem)).toBe(2);
    expect(pem).not.toContain(state.launcherPem.trim());
    expect(pem).not.toContain(state.leafPem.trim());
    expect(await readFile(bundle.caCertPath, "utf8")).toBe(state.launcherPem);
  });

  it("finds a sha256 entry in the login keychain, without colons and in any case, reading the keychains once", async () => {
    const fake = keychains(state.otherPem, state.corpPem);
    const fingerprint = fingerprintOf(state.corpPem).replaceAll(":", "");
    const bundle = await ensureTrustBundle({
      stateDir: state.stateDir,
      runner: fake.runner,
      platform: "darwin",
      extraCa: [{ sha256: fingerprint.toLowerCase() }, { sha256: fingerprint }],
    });
    const extra = await readFile(bundle.extraPemPath, "utf8");

    expect(fake.calls).toHaveLength(2);
    expect(count(extra)).toBe(1);
    expect(extra.trim()).toBe(state.corpPem.trim());
  });

  it("names a fingerprint that is in no keychain and points at the doctor and the login keychain", async () => {
    const missing = "ab".repeat(32);

    expect(
      await rejectionOf(
        ensureTrustBundle({
          stateDir: state.stateDir,
          runner: keychains(state.corpPem, state.otherPem).runner,
          platform: "darwin",
          extraCa: [{ sha256: missing }],
        }),
      ),
    ).toMatchObject({
      message: `tls.extraCa: no certificate with sha256 ${missing} in the macOS keychains`,
      hint: "run pinata doctor to get the sha256 of your network's CA; a CA that is in no keychain must be added to your login keychain first",
    });
  });

  it("refuses a certificate that is not a CA", async () => {
    const subject = new X509Certificate(state.leafPem).subject.split("\n").join(", ");

    expect(
      (
        await rejectionOf(
          ensureTrustBundle({
            stateDir: state.stateDir,
            runner: keychains(state.leafPem, "").runner,
            platform: "darwin",
            extraCa: [{ sha256: fingerprintOf(state.leafPem) }],
          }),
        )
      )?.message,
    ).toBe(`tls.extraCa: sha256 ${fingerprintOf(state.leafPem)} is ${subject}, which is not a CA`);
  });

  it("accepts a self-signed root that carries no CA flag", async () => {
    expect(new X509Certificate(state.plainRootPem).ca).toBe(false);

    const bundle = await ensureTrustBundle({
      stateDir: state.stateDir,
      runner: keychains(state.plainRootPem, "").runner,
      platform: "darwin",
      extraCa: [{ sha256: fingerprintOf(state.plainRootPem) }],
    });

    expect((await readFile(bundle.extraPemPath, "utf8")).trim()).toBe(state.plainRootPem.trim());
  });

  it("finds the certificate in one keychain when the other cannot be read", async () => {
    const fake = createScriptedRunner([
      { argv: ["security", "find-certificate", "-a", "-p", SYSTEM], result: { code: 50, stderr: "denied" } },
      { argv: ["security", "find-certificate", "-a", "-p", LOGIN], result: { stdout: state.corpPem } },
    ]);
    const bundle = await ensureTrustBundle({
      stateDir: state.stateDir,
      runner: fake.runner,
      platform: "darwin",
      extraCa: [{ sha256: fingerprintOf(state.corpPem) }],
    });

    expect((await readFile(bundle.extraPemPath, "utf8")).trim()).toBe(state.corpPem.trim());
  });

  it("refuses an expired CA and names its subject and expiry date", async () => {
    const certificate = new X509Certificate(state.corpPem);
    const expiry = new Date(certificate.validTo);

    expect(
      (
        await rejectionOf(
          ensureTrustBundle({
            stateDir: state.stateDir,
            runner: keychains(state.corpPem, "").runner,
            platform: "darwin",
            extraCa: [{ sha256: certificate.fingerprint256 }],
            now: expiry.getTime() + 1000,
          }),
        )
      )?.message,
    ).toBe(
      `tls.extraCa: sha256 ${certificate.fingerprint256} is ${certificate.subject.split("\n").join(", ")}, which expired on ${expiry.toISOString().slice(0, 10)}`,
    );
  });

  it("refuses a sha256 entry outside macOS without running security", async () => {
    const fake = createScriptedRunner([]);
    const fingerprint = fingerprintOf(state.corpPem);

    expect(
      (
        await rejectionOf(
          ensureTrustBundle({
            stateDir: state.stateDir,
            runner: fake.runner,
            platform: "linux",
            extraCa: [{ sha256: fingerprint }],
          }),
        )
      )?.message,
    ).toBe(`tls.extraCa: sha256 ${fingerprint} is looked up in the macOS keychains, and this host is linux`);
    expect(fake.calls).toEqual([]);
  });

  it("writes an empty, world-readable extra CA file without an extra CA", async () => {
    const fake = createScriptedRunner([]);
    const plain = await ensureTrustBundle({
      stateDir: state.stateDir,
      runner: fake.runner,
      platform: "linux",
      extraCa: [],
    });

    expect(fake.calls).toEqual([]);
    expect(count(await readFile(plain.extraPemPath, "utf8"))).toBe(0);
    expect((await stat(plain.extraPemPath)).mode & 0o777).toBe(0o644);
  });
});

describe("readMacosKeychains", () => {
  it("reads the System keychain and the login keychain by the name security resolves, in that order", async () => {
    const fake = keychains(`${state.corpPem}\nnot a certificate`, state.otherPem);
    const reading = await readMacosKeychains(fake.runner);

    expect(fake.calls.map(argvOf)).toEqual([
      ["security", "find-certificate", "-a", "-p", SYSTEM],
      ["security", "find-certificate", "-a", "-p", LOGIN],
    ]);
    expect(reading.certificates.map((entry) => entry.certificate.fingerprint256)).toEqual([
      fingerprintOf(state.corpPem),
      fingerprintOf(state.otherPem),
    ]);
    expect(reading.unreadable).toEqual([]);
  });
});
