import { errorMessage, inSequence, readTextOrUndefined } from "../../helpers/index.ts";
import { LauncherError, lastLine, pemCertificates, type RunResult, sha256Hex } from "../shared/index.ts";
import { type Colima, deferredWhileBusy, logHint } from "./profile.ts";
import type { VmShareOptions } from "./types.ts";

interface ShellOptions {
  input?: string;
  timeoutMs?: number;
}

type VmShell = (command: string[], options?: ShellOptions) => Promise<RunResult>;

const CERT_DIR = "/usr/local/share/ca-certificates/pinata";

const MARKER_DIR = "/etc/pinata";

const MARKER = `${MARKER_DIR}/extra.sha256`;

const ENGINE_SERVICES = ["containerd.service", "docker.service"];

const RESTART_TIMEOUT_MS = 60_000;

const ENGINE_RESTART_DELAYS_MS = [0, ...Array.from({ length: 59 }, () => 1000)];

const MISSING_FILE = "No such file or directory";

const FAILURE = "could not install the tls.extraCa certificates in the sandbox VM";

const DEFERRED = "pick up the tls.extraCa certificate change";

const certificatesIn = (text: string) => pemCertificates(text).map((pem) => `${pem.trim()}\n`);

const certPath = (index: number) => `${CERT_DIR}/pinata-extra-${index + 1}.crt`;

export const createColimaTrust = (colima: Colima, shell: VmShell) => {
  const step = async (command: string[], options: ShellOptions = {}) => {
    const result = await shell(["sudo", ...command], options).catch((error: unknown) => {
      throw new LauncherError(`${FAILURE}: ${errorMessage(error)}`, `see ${logHint(colima.profile)}`);
    });

    if (result.timedOut === true) {
      throw new LauncherError(
        `${FAILURE}: ${command.join(" ")} did not finish within ${(options.timeoutMs ?? 0) / 1000} s`,
        `run colima ssh --profile ${colima.profile} -- sudo ${command.join(" ")} to see why, then run pi again`,
      );
    }

    if (result.code !== 0) {
      throw new LauncherError(
        `${FAILURE}: ${command.join(" ")} failed: ${lastLine(result.stderr) || `exit ${result.code}`}`,
        `run colima ssh --profile ${colima.profile} -- sudo ${command.join(" ")} to see why, then run pi again`,
      );
    }
  };

  const vmMarker = async () => {
    const result = await shell(["cat", MARKER]).catch(() => undefined);

    if (result?.code === 0) {
      return result.stdout.trim();
    }

    return result?.stderr.includes(MISSING_FILE) === true ? "" : undefined;
  };

  const restartEngine = async () => {
    await step(["systemctl", "reset-failed", ...ENGINE_SERVICES]).catch(() => undefined);

    await step(["systemctl", "restart", ...ENGINE_SERVICES], { timeoutMs: RESTART_TIMEOUT_MS });
  };

  const awaitEngine = () =>
    colima.awaitEngine(
      "the sandbox VM engine did not come back after installing the tls.extraCa certificates",
      `run colima ssh --profile ${colima.profile} -- sudo systemctl restart docker`,
      ENGINE_RESTART_DELAYS_MS,
    );

  const install = async (certificates: string[], hash: string) => {
    await step(["rm", "-rf", "--", MARKER, CERT_DIR]);

    await step(["mkdir", "-p", "--", CERT_DIR, MARKER_DIR]);

    await inSequence(certificates, (pem, index) => step(["tee", "--", certPath(index)], { input: pem }));

    await step(["update-ca-certificates", "--fresh"]);

    await restartEngine();

    await step(["tee", "--", MARKER], { input: `${hash}\n` });

    await awaitEngine();
  };

  const remove = async () => {
    await step(["rm", "-rf", "--", CERT_DIR]);

    await step(["update-ca-certificates", "--fresh"]);

    await restartEngine();

    await step(["rm", "-f", "--", MARKER]);

    await awaitEngine();
  };

  const apply = async (certificates: string[], hash: string, options: VmShareOptions) => {
    if ((await vmMarker()) === hash) {
      return;
    }

    const sessions = await options.busy();

    if (sessions.count > 0) {
      options.report(deferredWhileBusy(DEFERRED, sessions));

      return;
    }

    options.report("installing the tls.extraCa certificates in the sandbox VM, one time");

    await (certificates.length === 0 ? remove() : install(certificates, hash));
  };

  const early: { marker?: Promise<string | undefined> } = {};

  const readEarly = () => {
    early.marker = vmMarker();
  };

  const takeMarker = () => {
    const marker = early.marker ?? vmMarker();

    early.marker = undefined;

    return marker;
  };

  const ensureTrust = async (pemPath: string, options: VmShareOptions) => {
    const certificates = certificatesIn((await readTextOrUndefined(pemPath)) ?? "");
    const hash = certificates.length === 0 ? "" : sha256Hex(certificates.join(""));

    if ((await takeMarker()) === hash) {
      return;
    }

    await colima.withLock(() => apply(certificates, hash, options));
  };

  return { ensureTrust, readEarly };
};
