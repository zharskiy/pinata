import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RETRY_AFTER_FAILURE_MS = 5 * 60 * 1000;
const FETCH_TIMEOUT_MS = 3000;
const NAMES = ["pinata", "pi"];

const repo = dirname(fileURLToPath(import.meta.url));

const gitEnv = { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_SSH_COMMAND: "ssh -o BatchMode=yes" };

const git = (args) =>
  execFileSync("git", ["-C", repo, ...args], {
    encoding: "utf8",
    env: gitEnv,
    timeout: FETCH_TIMEOUT_MS,
    stdio: ["ignore", "pipe", "pipe"],
  });

const failedRecently = (stamp) => {
  try {
    return Date.now() - statSync(stamp).mtimeMs < RETRY_AFTER_FAILURE_MS;
  } catch {
    return false;
  }
};

const fetchManifest = () => {
  const stamp = join(repo, ".state", "fetch-failed");

  if (failedRecently(stamp)) {
    process.stderr.write("the last fetch failed less than 5 minutes ago, using the last fetched manifest\n");

    return;
  }

  try {
    git(["fetch", "--quiet"]);

    rmSync(stamp, { force: true });
  } catch (error) {
    process.stderr.write(`fetch failed, using the last fetched manifest: ${error.message}\n`);

    mkdirSync(dirname(stamp), { recursive: true });

    writeFileSync(stamp, "");
  }
};

const core = (version) => String(version).split("-")[0].split(".").map(Number);

const isOlder = (current, floor) => {
  if (floor === undefined || current === floor) {
    return false;
  }

  const [have, want] = [core(current), core(floor)];

  if ([...have, ...want].some(Number.isNaN)) {
    return false;
  }

  const difference = want.map((part, index) => (have[index] ?? 0) - part).find((part) => part !== 0) ?? 0;

  return difference < 0 || (difference === 0 && String(current).includes("-"));
};

const shown = (path) => (path.startsWith(homedir()) ? `~${path.slice(homedir().length)}` : path);

const envelope = (status, fields) => ({ version: 1, status, command: `${shown(repo)}/update.sh`, ...fields });

const statusOf = (current, manifest) => {
  if (NAMES.some((name) => isOlder(current[name], manifest.required?.[name]))) {
    return "required";
  }

  return NAMES.some((name) => current[name] !== manifest[name]) ? "available" : "current";
};

const lineFor = (name, current, manifest) =>
  isOlder(current[name], manifest[name])
    ? `- ${name} ${current[name]} → ${manifest[name]}`
    : `- ${name} ${current[name]} differs from the pinned version ${manifest[name]}`;

const messageFor = (current, manifest, kind) => {
  const lines = NAMES.filter((name) => current[name] !== manifest[name]).map((name) => lineFor(name, current, manifest));
  const managed = kind === "managed" ? ["", `pi is pi's managed install; run \`${shown(repo)}/update.sh --remove-managed-pi\`.`] : [];

  return [...lines, ...managed].join("\n");
};

const current = { pinata: process.env.PINATA_VERSION, pi: process.env.PINATA_PI_VERSION };

if (current.pinata === undefined || current.pi === undefined) {
  process.stderr.write("PINATA_VERSION and PINATA_PI_VERSION must be set; pinata sets them\n");

  process.exit(2);
}

fetchManifest();

const manifest = JSON.parse(git(["show", "@{upstream}:versions.json"]));
const kind = process.env.PINATA_PI_KIND;
const compared = statusOf(current, manifest);
const status = kind === "managed" && compared === "current" ? "available" : compared;

const result = status === "current" ? envelope(status, {}) : envelope(status, { message: messageFor(current, manifest, kind) });

process.stdout.write(`${JSON.stringify(result)}\n`);
