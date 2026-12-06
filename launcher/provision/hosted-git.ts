interface HostedRepo {
  domain: string;
  user: string | null;
  project: string;
  committish: string | null;
}

interface Segments {
  user: string | null;
  project: string;
  committish: string;
}

interface Host {
  domain: string;
  protocols: string[];
  extract: (url: URL) => Segments | undefined;
}

const withoutGitSuffix = (project: string) => (project.endsWith(".git") ? project.slice(0, -4) : project);

const SHORT_HOST_PROTOCOLS = ["git+ssh:", "git+https:", "ssh:", "https:"];

const ownerAndProject = (url: URL, ignored: string): Segments | undefined => {
  const [, user, project, aux] = url.pathname.split("/", 4);

  if (aux === ignored || user === undefined || user === "" || project === undefined) {
    return undefined;
  }

  const name = withoutGitSuffix(project);

  return name === "" ? undefined : { user, project: name, committish: url.hash.slice(1) };
};

const github = (url: URL): Segments | undefined => {
  const [, user, project, type, tree] = url.pathname.split("/", 5);

  if (type !== undefined && type !== "" && type !== "tree") {
    return undefined;
  }

  const name = project === undefined ? "" : withoutGitSuffix(project);
  const committish = type === undefined || type === "" ? url.hash.slice(1) : String(tree);

  return user === undefined || user === "" || name === "" ? undefined : { user, project: name, committish };
};

const gitlab = (url: URL): Segments | undefined => {
  const path = url.pathname.slice(1);

  if (path.includes("/-/") || path.includes("/archive.tar.gz")) {
    return undefined;
  }

  const segments = path.split("/");
  const project = withoutGitSuffix(segments.pop() ?? "");
  const user = segments.join("/");

  return user === "" || project === "" ? undefined : { user, project, committish: url.hash.slice(1) };
};

const gist = (url: URL): Segments | undefined => {
  const [, user, project, aux] = url.pathname.split("/", 4);

  if (aux === "raw" || ((project === undefined || project === "") && (user === undefined || user === ""))) {
    return undefined;
  }

  return project === undefined || project === ""
    ? { user: null, project: withoutGitSuffix(user ?? ""), committish: url.hash.slice(1) }
    : { user: user ?? null, project: withoutGitSuffix(project), committish: url.hash.slice(1) };
};

const HOSTS: Readonly<Record<string, Host>> = {
  github: {
    domain: "github.com",
    protocols: ["git:", "http:", "git+ssh:", "git+https:", "ssh:", "https:"],
    extract: github,
  },
  bitbucket: {
    domain: "bitbucket.org",
    protocols: SHORT_HOST_PROTOCOLS,
    extract: (url) => ownerAndProject(url, "get"),
  },
  gitlab: { domain: "gitlab.com", protocols: SHORT_HOST_PROTOCOLS, extract: gitlab },
  gist: {
    domain: "gist.github.com",
    protocols: ["git:", "git+ssh:", "git+https:", "ssh:", "https:"],
    extract: gist,
  },
  sourcehut: {
    domain: "git.sr.ht",
    protocols: ["git+ssh:", "https:"],
    extract: (url) => ownerAndProject(url, "archive"),
  },
};

const hostOfDomain = (hostname: string) => {
  const domain = hostname.startsWith("www.") ? hostname.slice(4) : hostname;

  return Object.keys(HOSTS).find((name) => HOSTS[name]?.domain === domain);
};

const hostOfShortcut = (protocol: string) => Object.keys(HOSTS).find((name) => `${name}:` === protocol);

const PROTOCOLS = new Set([
  "git+ssh:",
  "ssh:",
  "git+https:",
  "git:",
  "http:",
  "https:",
  "git+http:",
  ...Object.keys(HOSTS).map((name) => `${name}:`),
]);

const isGitHubShorthand = (text: string) => {
  const hash = text.indexOf("#");
  const slash = text.indexOf("/");
  const secondSlash = text.indexOf("/", slash + 1);
  const colon = text.indexOf(":");
  const space = /\s/.exec(text);
  const at = text.indexOf("@");
  const onlyAfterHash = (index: number) => index === -1 || (hash > -1 && index > hash);

  return (
    (space === null || (hash > -1 && space.index > hash)) &&
    slash > 0 &&
    (hash > -1 ? text[hash - 1] !== "/" : !text.endsWith("/")) &&
    !text.startsWith(".") &&
    onlyAfterHash(at) &&
    onlyAfterHash(colon) &&
    onlyAfterHash(secondSlash)
  );
};

const lastIndexBefore = (text: string, char: string, before: string) => {
  const end = text.indexOf(before);

  return text.lastIndexOf(char, end > -1 ? end : Number.POSITIVE_INFINITY);
};

const urlOrUndefined = (text: string) => {
  try {
    return new URL(text);
  } catch {
    return undefined;
  }
};

const withProtocol = (text: string) => {
  const colon = text.indexOf(":");

  if (PROTOCOLS.has(text.slice(0, colon + 1)) || (colon >= 0 && text.slice(colon, colon + 3) === "://")) {
    return text;
  }

  const at = text.indexOf("@");

  if (at > -1) {
    return at > colon ? `git+ssh://${text}` : text;
  }

  return `${text.slice(0, colon + 1)}//${text.slice(colon + 1)}`;
};

const corrected = (text: string) => {
  const at = lastIndexBefore(text, "@", "#");
  const colon = lastIndexBefore(text, ":", "#");
  const slashed = colon > at ? `${text.slice(0, colon)}/${text.slice(colon + 1)}` : text;

  return lastIndexBefore(slashed, ":", "#") === -1 && !slashed.includes("//")
    ? `git+ssh://${slashed}`
    : slashed;
};

const parsedGitUrl = (text: string) => {
  const protocolled = withProtocol(text);

  return urlOrUndefined(protocolled) ?? urlOrUndefined(corrected(protocolled));
};

const shortcutSegments = (url: URL) => {
  const pathname = url.pathname.startsWith("/") ? url.pathname.slice(1) : url.pathname;
  const at = pathname.indexOf("@");
  const path = at > -1 ? pathname.slice(at + 1) : pathname;
  const slash = path.lastIndexOf("/");
  const user = slash > -1 ? decodeURIComponent(path.slice(0, slash)) : null;
  const project = withoutGitSuffix(decodeURIComponent(slash > -1 ? path.slice(slash + 1) : path));

  return {
    user: user === "" ? null : user,
    project,
    committish: url.hash === "" ? null : decodeURIComponent(url.hash.slice(1)),
  };
};

const domainSegments = (url: URL, host: Host) => {
  const segments = host.protocols.includes(url.protocol) ? host.extract(url) : undefined;

  return segments === undefined
    ? undefined
    : {
        user:
          segments.user === null || segments.user === "" ? segments.user : decodeURIComponent(segments.user),
        project: decodeURIComponent(segments.project),
        committish: decodeURIComponent(segments.committish),
      };
};

/**
 * The repo a hosted git source names, read as the `fromUrl` of the hosted-git-info package that
 * pi's `parseGitUrl` calls.
 */
export const hostedRepo = (text: string): HostedRepo | undefined => {
  const url = text === "" ? undefined : parsedGitUrl(isGitHubShorthand(text) ? `github:${text}` : text);
  const shortcut = url === undefined ? undefined : hostOfShortcut(url.protocol);
  const name = url === undefined ? undefined : (shortcut ?? hostOfDomain(url.hostname));
  const host = name === undefined ? undefined : HOSTS[name];

  if (url === undefined || host === undefined) {
    return undefined;
  }

  try {
    const segments = shortcut === undefined ? domainSegments(url, host) : shortcutSegments(url);

    return segments === undefined ? undefined : { domain: host.domain, ...segments };
  } catch {
    return undefined;
  }
};
