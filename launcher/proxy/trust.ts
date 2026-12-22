import type { X509Certificate } from "node:crypto";
import { readTextOrUndefined } from "../../shared/helpers/index.ts";
import type { ExtraCa } from "../config/index.ts";
import {
  type CommandRunner,
  LauncherError,
  parsedCertificate,
  pemCertificates,
  stateLayout,
  writeLauncherFile,
} from "../shared/index.ts";
import { openLauncherCa } from "./tls-ca.ts";

export interface TrustBundleInput {
  stateDir: string;
  runner: CommandRunner;
  platform: NodeJS.Platform;
  extraCa: ExtraCa[];
  now?: number;
}

export interface TrustBundle {
  caCertPath: string;
  extraPemPath: string;
}

const MACOS_KEYCHAINS = ["/Library/Keychains/System.keychain", "login.keychain"];

const PUBLIC_MODE = 0o644;

const certificatesIn = (text: string) =>
  pemCertificates(text).flatMap((pem) => {
    const certificate = parsedCertificate(pem);

    return certificate === undefined ? [] : [{ pem, certificate }];
  });

const bareFingerprint = (value: string) => value.replaceAll(":", "").toUpperCase();

const subjectOf = (certificate: X509Certificate) => certificate.subject.split("\n").join(", ");

const dayOf = (date: string) => new Date(date).toISOString().slice(0, 10);

const isSelfSigned = (certificate: X509Certificate) =>
  certificate.issuer === certificate.subject && certificate.verify(certificate.publicKey);

const usableProblem = (certificate: X509Certificate, now: number) => {
  if (!certificate.ca && !isSelfSigned(certificate)) {
    return "which is not a CA";
  }

  if (Date.parse(certificate.validTo) < now) {
    return `which expired on ${dayOf(certificate.validTo)}`;
  }

  return Date.parse(certificate.validFrom) > now
    ? `which is valid only from ${dayOf(certificate.validFrom)}`
    : undefined;
};

type Found = ReturnType<typeof certificatesIn>[number] & { fingerprint: string };

const checkUsable = (now: number) => (found: Found) => {
  const problem = usableProblem(found.certificate, now);

  if (problem !== undefined) {
    throw new LauncherError(
      `tls.extraCa: sha256 ${found.fingerprint} is ${subjectOf(found.certificate)}, ${problem}`,
    );
  }

  return found.pem;
};

interface KeychainReading {
  certificates: ReturnType<typeof certificatesIn>;
  unreadable: string[];
}

const keychainCertificates = async (runner: CommandRunner, keychain: string): Promise<KeychainReading> => {
  const result = await runner
    .run("security", ["find-certificate", "-a", "-p", keychain])
    .catch(() => undefined);

  return result?.code === 0
    ? { certificates: certificatesIn(result.stdout), unreadable: [] }
    : { certificates: [], unreadable: [keychain] };
};

export const readMacosKeychains = async (runner: CommandRunner): Promise<KeychainReading> => {
  const readings = await Promise.all(
    MACOS_KEYCHAINS.map((keychain) => keychainCertificates(runner, keychain)),
  );

  return {
    certificates: readings.flatMap((reading) => reading.certificates),
    unreadable: readings.flatMap((reading) => reading.unreadable),
  };
};

const keychainReader = (input: TrustBundleInput) => {
  let loaded: Promise<KeychainReading> | undefined;

  return () => {
    loaded ??= readMacosKeychains(input.runner);

    return loaded;
  };
};

export const unreadableKeychains = (unreadable: string[]) =>
  `security find-certificate could not read ${unreadable.join(", ")}`;

const unreadableNote = (unreadable: string[]) =>
  unreadable.length === 0 ? "" : ` (${unreadableKeychains(unreadable)})`;

const keychainCertificate = async (
  fingerprint: string,
  platform: NodeJS.Platform,
  keychains: ReturnType<typeof keychainReader>,
): Promise<Found> => {
  if (platform !== "darwin") {
    throw new LauncherError(
      `tls.extraCa: sha256 ${fingerprint} is looked up in the macOS keychains, and this host is ${platform}`,
    );
  }

  const wanted = bareFingerprint(fingerprint);
  const { certificates, unreadable } = await keychains();
  const match = certificates.find((entry) => bareFingerprint(entry.certificate.fingerprint256) === wanted);

  if (match === undefined) {
    throw new LauncherError(
      `tls.extraCa: no certificate with sha256 ${fingerprint} in the macOS keychains${unreadableNote(unreadable)}`,
      `run pinata doctor to get the sha256 of your network's CA; a CA that is in no keychain must be added to your login keychain first`,
    );
  }

  return { ...match, fingerprint };
};

const writeIfChanged = async (path: string, text: string) => {
  const current = await readTextOrUndefined(path);

  if (current !== text) {
    await writeLauncherFile(path, text, { mode: PUBLIC_MODE });
  }
};

const pemText = (certificates: string[]) => certificates.map((pem) => `${pem.trim()}\n`).join("");

export const ensureTrustBundle = async (input: TrustBundleInput): Promise<TrustBundle> => {
  const keychains = keychainReader(input);
  const found = await Promise.all(
    input.extraCa.map((entry) => keychainCertificate(entry.sha256, input.platform, keychains)),
  );
  const usable = found.map(checkUsable(input.now ?? Date.now()));
  const extras = [...new Set(usable.map((pem) => pem.trim()))];
  const ca = await openLauncherCa({ stateDir: input.stateDir, runner: input.runner });
  const extraPemPath = stateLayout(input.stateDir).extraPem;

  await writeIfChanged(extraPemPath, pemText(extras));

  return { caCertPath: ca.certPath, extraPemPath };
};
