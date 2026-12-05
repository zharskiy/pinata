import { hrefWithoutUserinfo, isPlainObject, parsedUrl } from "../../helpers/index.ts";
import type { JsonObject } from "../shared/index.ts";

export const sourceOfEntry = (entry: unknown) => {
  if (typeof entry === "string") {
    return entry;
  }

  return isPlainObject(entry) && typeof entry.source === "string" ? entry.source : undefined;
};

export const withSource = (entry: unknown, source: string) =>
  typeof entry === "string" ? source : { ...(entry as JsonObject), source };

const NPM_PREFIX = "npm:";

const NPM_SPEC = /^(@[A-Za-z0-9][A-Za-z0-9._~-]*\/)?[A-Za-z0-9][A-Za-z0-9._~-]*(@[A-Za-z0-9._^~<>=|*+ -]+)?$/;

const GIT_PREFIX = /^git:(?!\/\/)/;

const GIT_PART = /^[A-Za-z0-9._-]+$/;

const GIT_HOST = /^[A-Za-z0-9.-]+$/;

const GIT_REF = /^[A-Za-z0-9._/-]+$/;

const SCP_SOURCE = /^git@([^:]+):(.+)$/;

const SHORT_SOURCE = /^([^/]+)\/(.+)$/;

const isRepoPath = (path: string) => {
  const parts = path.replace(/\.git$/, "").split("/");

  return parts.length >= 2 && parts.every((part) => GIT_PART.test(part) && part !== "." && part !== "..");
};

const withoutRef = (path: string) => {
  const [repo = "", ref] = path.split(/[@#]/, 2);

  return ref === undefined || GIT_REF.test(ref) ? repo : undefined;
};

const isGitPath = (host: string, path: string) => {
  const repo = withoutRef(path);

  return GIT_HOST.test(host) && repo !== undefined && isRepoPath(repo);
};

const GIT_PROTOCOLS = ["https:", "http:", "ssh:", "git:"];

const GIT_URL = /^(https?|ssh|git):\/\//;

const isGitUrl = (text: string) => {
  try {
    const url = new URL(text);
    const ref = url.hash.slice(1);

    return (
      GIT_PROTOCOLS.includes(url.protocol) &&
      url.search === "" &&
      (ref === "" || GIT_REF.test(ref)) &&
      isGitPath(url.hostname, url.pathname.replace(/^\/+|\/+$/g, ""))
    );
  } catch {
    return false;
  }
};

const isPrefixedGitShorthand = (text: string) => {
  const scp = SCP_SOURCE.exec(text);
  const short = scp === null ? SHORT_SOURCE.exec(text) : null;

  if (scp !== null) {
    return isGitPath(scp[1] ?? "", scp[2] ?? "");
  }

  return short !== null && (short[1] ?? "").includes(".") && isGitPath(short[1] ?? "", short[2] ?? "");
};

const isGitSource = (source: string) => {
  const text = source.trim();

  if (!GIT_PREFIX.test(text)) {
    return GIT_URL.test(text) && isGitUrl(text);
  }

  const rest = text.slice("git:".length).trim();

  return GIT_URL.test(rest) ? isGitUrl(rest) : isPrefixedGitShorthand(rest);
};

type PackageSource =
  | { kind: "remote" }
  | { kind: "refused"; reason: string }
  | { kind: "local"; text: string };

export const classifySource = (source: string): PackageSource => {
  if (source.startsWith(NPM_PREFIX)) {
    return NPM_SPEC.test(source.slice(NPM_PREFIX.length).trim())
      ? { kind: "remote" }
      : { kind: "refused", reason: "is not a plain npm package name and version" };
  }

  return isGitSource(source) ? { kind: "remote" } : { kind: "local", text: source.trim() };
};

export const isRemoteSource = (source: string) => classifySource(source).kind === "remote";

const REMOTE_FORM = /^(?:npm:|git:|https?:\/\/|ssh:\/\/)/;

export const isUnreadableRemote = (source: string) =>
  REMOTE_FORM.test(source.trim()) && !isRemoteSource(source);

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
