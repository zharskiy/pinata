import { posix } from "node:path";
import { hrefWithoutUserinfo, isPlainObject, parsedUrl } from "../../shared/helpers/index.ts";
import type { JsonObject } from "../shared/index.ts";
import { hostedRepo } from "./hosted-git.ts";

export const sourceOfEntry = (entry: unknown) => {
  if (typeof entry === "string") {
    return entry;
  }

  return isPlainObject(entry) && typeof entry.source === "string" ? entry.source : undefined;
};

export const withSource = (entry: unknown, source: string) =>
  typeof entry === "string" ? source : { ...(entry as JsonObject), source };

export interface GitSource {
  type: "git";
  repo: string;
  host: string;
  path: string;
  ref?: string;
}

export type PackageSource =
  | { type: "npm"; name: string; version?: string }
  | GitSource
  | { type: "local"; path: string };

const NPM_PREFIX = "npm:";

const NPM_SPEC = /^(@?[^@]+(?:\/[^@]+)?)(?:@(.+))?$/;

const NON_LOCAL_PREFIXES = ["npm:", "git:", "github:", "http:", "https:", "ssh:", "builtin:"];

const GIT_PREFIX = "git:";

const GIT_URL = /^(https?|ssh|git):\/\//i;

const GIT_URL_PREFIXES = ["https://", "http://", "ssh://", "git://"];

const SCP_SOURCE = /^git@([^:]+):(.+)$/;

const URL_PREFIXES = ["http://", "https://", "ssh://", "git://", "git@"];

const splitAt = (repo: string, path: string, join: (repoPath: string) => string) => {
  const at = path.indexOf("@");
  const repoPath = path.slice(0, at);
  const ref = path.slice(at + 1);

  return at < 0 || repoPath === "" || ref === "" ? { repo } : { repo: join(repoPath), ref };
};

const splitUrlRef = (url: string) => {
  try {
    const parsed = new URL(url);

    return splitAt(url, parsed.pathname.replace(/^\/+/, ""), (repoPath) => {
      parsed.pathname = `/${repoPath}`;

      return parsed.toString().replace(/\/$/, "");
    });
  } catch {
    return { repo: url };
  }
};

const splitRef = (url: string): { repo: string; ref?: string } => {
  const scp = SCP_SOURCE.exec(url);

  if (scp !== null) {
    return splitAt(url, scp[2] ?? "", (repoPath) => `git@${scp[1] ?? ""}:${repoPath}`);
  }

  if (url.includes("://")) {
    return splitUrlRef(url);
  }

  const slash = url.indexOf("/");

  return slash < 0
    ? { repo: url }
    : splitAt(url, url.slice(slash + 1), (repoPath) => `${url.slice(0, slash)}/${repoPath}`);
};

const decodedOrUndefined = (value: string) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
};

const isUnsafePart = (value: string, allowSlash: boolean) => {
  const decoded = decodedOrUndefined(value);

  return (
    decoded === undefined ||
    [value, decoded].some(
      (text) =>
        text.includes("\0") ||
        text.includes("\\") ||
        text.startsWith("/") ||
        (!allowSlash && text.includes("/")) ||
        text.split("/").includes(".."),
    )
  );
};

const gitSource = (repo: string, host: string, path: string, ref: string | undefined) => {
  const repoPath = path.replace(/\.git$/, "").replace(/^\/+/, "");

  if (path.startsWith("/") || host === "" || repoPath === "" || repoPath.split("/").length < 2) {
    return undefined;
  }

  return isUnsafePart(host, false) || isUnsafePart(repoPath, true)
    ? undefined
    : ({ type: "git", repo, host, path: repoPath, ...(ref === undefined ? {} : { ref }) } as const);
};

const genericLocation = (repo: string) => {
  const scp = SCP_SOURCE.exec(repo);

  if (scp !== null) {
    return { repo, host: scp[1] ?? "", path: scp[2] ?? "" };
  }

  if (GIT_URL_PREFIXES.some((prefix) => repo.startsWith(prefix))) {
    const url = parsedUrl(repo);

    return url === undefined
      ? undefined
      : { repo, host: url.hostname, path: url.pathname.replace(/^\/+/, "") };
  }

  const slash = repo.indexOf("/");
  const host = repo.slice(0, slash);

  return slash < 0 || (!host.includes(".") && host !== "localhost")
    ? undefined
    : { repo: `https://${repo}`, host, path: repo.slice(slash + 1) };
};

const genericGitSource = (url: string) => {
  const split = splitRef(url);
  const location = genericLocation(split.repo);

  return location === undefined
    ? undefined
    : gitSource(location.repo, location.host, location.path, split.ref);
};

const hostedCandidates = (url: string, split: { repo: string; ref?: string }, prefix: string) =>
  [split.ref === undefined ? undefined : `${prefix}${split.repo}#${split.ref}`, `${prefix}${url}`].flatMap(
    (candidate) => {
      const hosted = candidate === undefined ? undefined : hostedRepo(candidate);

      return hosted === undefined || (split.ref !== undefined && hosted.project.includes("@"))
        ? []
        : [hosted];
    },
  );

const hostedGitSource = (url: string) => {
  const split = splitRef(url);
  const direct = hostedCandidates(url, split, "")[0];
  const viaHttps = direct === undefined ? hostedCandidates(url, split, "https://")[0] : undefined;
  const hosted = direct ?? viaHttps;

  if (hosted === undefined) {
    return undefined;
  }

  const written = direct !== undefined && URL_PREFIXES.some((prefix) => split.repo.startsWith(prefix));
  const repo = written ? split.repo : `https://${split.repo}`;
  const ref = hosted.committish || split.ref || undefined;

  return { source: gitSource(repo, hosted.domain, `${hosted.user}/${hosted.project}`, ref) };
};

const parsedGit = (source: string) => {
  const text = source.trim();
  const prefixed = text.startsWith(GIT_PREFIX);
  const url = prefixed ? text.slice(GIT_PREFIX.length).trim() : text;

  if (!prefixed && !GIT_URL.test(url)) {
    return undefined;
  }

  const hosted = hostedGitSource(url);

  return hosted === undefined ? genericGitSource(url) : hosted.source;
};

/**
 * Reads a package source the way pi's `DefaultPackageManager.parseSource` does, with its git
 * branch as pi's `parseGitUrl`: `npm:` is npm, a source pi takes for a git repo is git, and any
 * other source is a local path.
 */
export const parsePackageSource = (source: string): PackageSource => {
  if (source.startsWith(NPM_PREFIX)) {
    const spec = source.slice(NPM_PREFIX.length).trim();
    const match = NPM_SPEC.exec(spec);
    const version = match?.[2];

    return { type: "npm", name: match?.[1] ?? spec, ...(version === undefined ? {} : { version }) };
  }

  const text = source.trim();
  const git = NON_LOCAL_PREFIXES.some((prefix) => text.startsWith(prefix)) ? parsedGit(source) : undefined;

  return git ?? { type: "local", path: source };
};

export const isRemoteSource = (source: string) => parsePackageSource(source).type !== "local";

export const NPM_NAME = /^(?:@[a-z0-9~][\w.~-]*\/)?[a-z0-9~][\w.~-]*(?<!\.tgz|\.tar|\.tar\.gz)$/i;

const NPM_RANGE_OR_TAG = /^(?![.\s])[\w.^~<>=|*+ -]+(?<![\s]|\.tgz|\.tar|\.tar\.gz)$/i;

const NPM_REMOTE =
  /^(?:(?:https?|git|ssh|git\+(?:ssh|https?)):\/\/(?!-)|(?:github|gitlab|bitbucket|gist):)[^\s]+$/i;

const isRegistrySpec = (name: string, version: string | undefined) =>
  NPM_NAME.test(name) && (version === undefined || NPM_RANGE_OR_TAG.test(version));

const isAliasSpec = (version: string) => {
  const match = version.startsWith(NPM_PREFIX) ? NPM_SPEC.exec(version.slice(NPM_PREFIX.length)) : null;

  return match !== null && isRegistrySpec(match[1] ?? "", match[2]);
};

const isPlainNpmSpec = (name: string, version: string | undefined) =>
  NPM_NAME.test(name) &&
  (version === undefined ||
    NPM_RANGE_OR_TAG.test(version) ||
    NPM_REMOTE.test(version) ||
    isAliasSpec(version));

/**
 * Why host pi must not install this source, or undefined. An npm spec passes only as a package
 * name with no version, a range or tag, a remote address or an `npm:` alias, since npm reads any
 * other spec as a folder or file that may lie where a sandbox can write. A git ref starting with
 * `-` would reach host git as an option.
 */
export const hostInstallRefusal = (source: PackageSource) => {
  if (source.type === "npm" && !isPlainNpmSpec(source.name, source.version)) {
    return "is not an npm package name with a version or tag, an npm: alias or a remote such as github:user/repo, so npm could read it as a local path, which pinata cannot check against the folders a sandbox can rewrite";
  }

  return source.type === "git" && source.ref?.startsWith("-") === true
    ? "names a git ref starting with -, which git would read as an option"
    : undefined;
};

/** The folder under pi's git dir that pi clones a git source into, as `path.join` resolves it. */
export const checkoutOf = (git: GitSource) => posix.join(git.host, git.path).replace(/\/+$/, "");

/**
 * The git source pinned to `ref`, written as the source was, or undefined when pi would not read
 * the pinned text as the same repo at that ref.
 */
export const withGitRef = (source: string, ref: string) => {
  const parsed = parsePackageSource(source);
  const text = source.trim();
  const prefix = text.startsWith(GIT_PREFIX) ? GIT_PREFIX : "";
  const repo = splitRef(text.slice(prefix.length).trim()).repo.replace(/#.*$/, "").replace(/\/+$/, "");
  const pinned = `${prefix}${repo}@${ref}`;
  const reread = parsePackageSource(pinned);

  return parsed.type === "git" &&
    reread.type === "git" &&
    checkoutOf(reread) === checkoutOf(parsed) &&
    reread.ref === ref
    ? pinned
    : undefined;
};

const URL_IN_SOURCE = /^((?:git:)?)([a-z][a-z0-9+.-]*:\/\/.*)$/i;

const WEB_PROTOCOLS = new Set(["http:", "https:"]);

const carriesCredential = (url: URL) =>
  url.password !== "" || (url.username !== "" && WEB_PROTOCOLS.has(url.protocol));

export const withoutSourceCredential = (source: string) => {
  const match = URL_IN_SOURCE.exec(source);
  const url = match === null ? undefined : parsedUrl(match[2] ?? "");

  if (match === null || url === undefined || !carriesCredential(url)) {
    return undefined;
  }

  const host = url.host;

  return { source: `${match[1] ?? ""}${hrefWithoutUserinfo(url)}`, host };
};

export const credentialHosts = (packages: unknown) =>
  (Array.isArray(packages) ? packages : []).flatMap((entry) => {
    const source = sourceOfEntry(entry);
    const stripped = source === undefined ? undefined : withoutSourceCredential(source);

    return stripped === undefined ? [] : [stripped.host];
  });
