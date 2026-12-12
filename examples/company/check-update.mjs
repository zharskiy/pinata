import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = dirname(fileURLToPath(import.meta.url));

const git = (args) =>
  execFileSync("git", ["-C", repo, ...args], {
    encoding: "utf8",
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_SSH_COMMAND: "ssh -o BatchMode=yes" },
    timeout: 3000,
    stdio: ["ignore", "pipe", "pipe"],
  });

const EXTENSIONS = "npm:@zharskiy/pinata@";

const agentDir = (process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent")).replace(
  /^~(?=\/|$)/,
  homedir(),
);

const extensionsVersion = () => {
  try {
    const { packages = [] } = JSON.parse(readFileSync(join(agentDir, "settings.json"), "utf8"));
    const source = packages
      .map((entry) => (typeof entry === "string" ? entry : entry?.source))
      .find((entry) => typeof entry === "string" && entry.startsWith(EXTENSIONS));

    return source?.slice(EXTENSIONS.length);
  } catch {
    return undefined;
  }
};

const installed = {
  pinata: process.env.PINATA_VERSION,
  pi: process.env.PINATA_PI_VERSION,
  extensions: extensionsVersion(),
};

try {
  git(["fetch", "--quiet"]);
} catch (error) {
  process.stderr.write(`fetch failed, using the last fetched manifest: ${error.message}\n`);
}

const manifest = JSON.parse(git(["show", "@{upstream}:versions.json"]));
const differing = ["pinata", "pi", "extensions"].filter((name) => installed[name] !== manifest[name]);
const status = differing.length === 0 ? "current" : manifest.required === true ? "required" : "available";

const lines = differing.map((name) => `- ${name} ${installed[name] ?? "unknown"} → ${manifest[name]}`);
const message = ["The team is on new versions. Run `pinata update`.", "", ...lines].join("\n");

const entries = readFileSync(join(repo, "CHANGELOG.md"), "utf8")
  .split(/^(?=## )/m)
  .filter((part) => part.startsWith("## "));
const top = entries[0]?.trim();
const changelog =
  top === undefined
    ? undefined
    : { id: top.split("\n")[0].slice(3).trim(), title: "Acme Changelog", markdown: top };

process.stdout.write(
  `${JSON.stringify({ status, ...(status === "current" ? {} : { message }), ...(changelog && { changelog }) })}\n`,
);
