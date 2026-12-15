import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { homedir } from "node:os";
import { dirname, join, sep } from "node:path";

const home = homedir();

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

const isStringArray = (value) => Array.isArray(value) && value.every((item) => typeof item === "string");

const isStringRecord = (value) =>
  isObject(value) && Object.values(value).every((item) => typeof item === "string");

const printable = (text) =>
  text.replace(/[\p{Cc}\u061c\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/gu, "");

const tilde = (text) => text.split(`${home}${sep}`).join(`~${sep}`);

const say = (line) => process.stdout.write(`import-mcp: ${printable(line)}\n`);

const warn = (line) => process.stderr.write(`import-mcp: ${printable(tilde(line))}\n`);

const parseJson = (text) => {
  try {
    return JSON.parse(text);
  } catch (error) {
    const at = /\(line (\d+) column (\d+)\)/.exec(error.message);

    throw new Error(at ? `invalid JSON at line ${at[1]}, column ${at[2]}` : "invalid JSON");
  }
};

const parsedUrl = (value) => (typeof value === "string" && URL.canParse(value) ? new URL(value) : undefined);

const lastSegment = (url) => parsedUrl(url)?.pathname.replace(/\/+$/, "").split("/").at(-1)?.toLowerCase();

const isLoopback = (url) => {
  const parsed = parsedUrl(url);

  return (
    parsed !== undefined &&
    ["http:", "https:"].includes(parsed.protocol) &&
    ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname)
  );
};

const isLoopbackSse = (url) => isLoopback(url) && lastSegment(url) === "sse";

const legacySse = (raw) =>
  typeof raw.url === "string" &&
  (raw.type === "sse" || (raw.type === undefined && lastSegment(raw.url) === "sse"));

const sibling = (url, leaf) => {
  const { origin, pathname } = new URL(url);
  const segments = pathname.replace(/\/+$/, "").split("/");
  const kept = segments.at(-1)?.toLowerCase() === "sse" ? segments.slice(0, -1) : segments;

  return `${origin}${[...kept, leaf].join("/")}`;
};

const sseSiblings = (url) => [sibling(url, "mcp"), sibling(url, "stream")];

const transportSkip = (type) => {
  if (type === "sse") {
    return "uses the legacy SSE transport, which pi does not support, and has no url";
  }

  if (type === "ws") {
    return "uses the WebSocket transport, which pi does not support";
  }

  const named =
    typeof type === "string" ? `transport type ${JSON.stringify(type)}` : "an unsupported transport type";

  return `has ${named}; pi supports only stdio, http and streamable-http`;
};

const pickStdio = (raw, type) => {
  if (raw.args !== undefined && !isStringArray(raw.args)) {
    return "has args that are not a list of strings";
  }

  if (raw.env !== undefined && !isStringRecord(raw.env)) {
    return "has env values that are not strings";
  }

  return {
    ...type,
    command: raw.command,
    ...(raw.args === undefined ? {} : { args: raw.args }),
    ...(raw.env === undefined ? {} : { env: { ...raw.env } }),
    ...(typeof raw.cwd === "string" ? { cwd: raw.cwd } : {}),
  };
};

const pickHttp = (raw, type) => {
  if (!URL.canParse(raw.url)) {
    return "has a url that is not a valid URL";
  }

  if (raw.headers !== undefined && !isStringRecord(raw.headers)) {
    return "has header values that are not strings";
  }

  return { ...type, url: raw.url, ...(raw.headers === undefined ? {} : { headers: { ...raw.headers } }) };
};

const pick = (raw) => {
  if (raw.type === "sse" && typeof raw.url === "string") {
    return pick({ ...raw, type: undefined, command: undefined });
  }

  if (raw.type !== undefined && !["stdio", "http", "streamable-http"].includes(raw.type)) {
    return transportSkip(raw.type);
  }

  const type = raw.type === undefined ? {} : { type: raw.type };

  if (typeof raw.command === "string" && (raw.type === undefined || raw.type === "stdio")) {
    return pickStdio(raw, type);
  }

  if (typeof raw.url === "string" && raw.type !== "stdio") {
    return pickHttp(raw, type);
  }

  return 'needs "command" (stdio) or "url" (streamable HTTP)';
};

const LITERAL_FIELDS = ["command", "cwd", "url"];

const mapRecord = (server, field, map) =>
  isStringRecord(server[field])
    ? {
        [field]: Object.fromEntries(
          Object.entries(server[field]).map(([key, value]) => [key, map(`${field}.${key}`, value)]),
        ),
      }
    : {};

const mapStrings = (server, map) => ({
  ...server,
  ...Object.fromEntries(
    LITERAL_FIELDS.filter((field) => typeof server[field] === "string").map((field) => [
      field,
      map(field, server[field]),
    ]),
  ),
  ...(isStringArray(server.args) ? { args: server.args.map((arg) => map("args", arg)) } : {}),
  ...mapRecord(server, "env", map),
  ...mapRecord(server, "headers", map),
});

const strings = (server) => [
  ...LITERAL_FIELDS.filter((field) => typeof server[field] === "string").map((field) => [
    field,
    server[field],
  ]),
  ...(isStringArray(server.args) ? server.args.map((arg) => ["args", arg]) : []),
  ...["env", "headers"].flatMap((field) =>
    isStringRecord(server[field])
      ? Object.entries(server[field]).map(([key, value]) => [`${field}.${key}`, value])
      : [],
  ),
];

const isEnvOrHeader = (field) => /^(env|headers)\./.test(field);

const escapeCommands = (server, notes) =>
  mapStrings(server, (field, value) => {
    if (!isEnvOrHeader(field) || !value.startsWith("!")) {
      return value;
    }

    notes.push(
      `${field} starts with "!", which pi would run as a command; written as "$!..." to keep it literal`,
    );

    return `$${value}`;
  });

const warnUnexpanded = (server, notes) => {
  const fields = [
    ...new Set(
      strings(server)
        .filter(([field, value]) => !isEnvOrHeader(field) && /\$\{[^}]*\}/.test(value))
        .map(([field]) => field),
    ),
  ];

  if (fields.length > 0) {
    notes.push(
      `pi expands variables only in env and headers; ${fields.join(", ")} keep their \${...} text as written`,
    );
  }
};

const dropUnknown = (raw, known, notes) => {
  const unknown = Object.keys(raw).filter((key) => !known.includes(key));

  if (unknown.length > 0) {
    notes.push(`dropped ${unknown.join(", ")}: pi has no such field`);
  }
};

const CLAUDE_KEYS = [
  "type",
  "command",
  "args",
  "env",
  "cwd",
  "url",
  "headers",
  "headersHelper",
  "timeout",
  "oauth",
];

const OAUTH_KEYS = ["clientId", "callbackPort", "authServerMetadataUrl", "scope"];

const AUTHORIZATION_FROM_JSON =
  'node -e \'let s="";process.stdin.on("data",(d)=>{s+=d}).on("end",()=>{const h=JSON.parse(s);const k=Object.keys(h).find((k)=>k.toLowerCase()==="authorization");process.stdout.write(k?String(h[k]):"")})\'';

const withHelper = (server, raw, notes) => {
  if (raw.headersHelper === undefined) {
    return server;
  }

  if (typeof raw.headersHelper !== "string" || !("url" in server)) {
    notes.push("dropped headersHelper: not a command on an HTTP server");

    return server;
  }

  notes.push(
    "headersHelper became an Authorization header that runs it (!command); pi keeps the output for the whole session, and other headers it prints must be added by hand",
  );

  return {
    ...server,
    headers: { ...server.headers, Authorization: `!(${raw.headersHelper}) | ${AUTHORIZATION_FROM_JSON}` },
  };
};

const withTimeout = (server, raw, notes) => {
  if (raw.timeout === undefined) {
    return server;
  }

  if (typeof raw.timeout !== "number" || !(raw.timeout > 0)) {
    notes.push("dropped timeout: not a positive number of milliseconds");

    return server;
  }

  const timeout = Math.ceil(raw.timeout / 1000);

  notes.push(`timeout ${raw.timeout} ms became ${timeout} s`);

  return { ...server, timeout };
};

const withOAuth = (server, raw, notes) => {
  if (raw.oauth === undefined) {
    return server;
  }

  if (!isObject(raw.oauth) || !("url" in server)) {
    notes.push("dropped oauth: not an object on an HTTP server");

    return server;
  }

  const kept = Object.fromEntries(
    OAUTH_KEYS.filter((key) => raw.oauth[key] !== undefined).map((key) => [key, raw.oauth[key]]),
  );
  const dropped = Object.keys(raw.oauth).filter((key) => !OAUTH_KEYS.includes(key));

  if (dropped.length > 0) {
    notes.push(`dropped oauth ${dropped.join(", ")}: pi has no such field`);
  }

  return Object.keys(kept).length > 0 ? { ...server, oauth: kept } : server;
};

const convertClaude = (raw) => {
  const picked = pick(raw);

  if (typeof picked === "string") {
    return { skip: picked };
  }

  const notes = [];
  const undefaulted = mapStrings(picked, (field, value) =>
    value.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*):-[^}]*\}/g, (_, name) => {
      notes.push(`${field}: \${${name}:-…} became \${${name}}; pi has no defaults, so set ${name}`);

      return `\${${name}}`;
    }),
  );
  const escaped = escapeCommands(undefaulted, notes);
  const server = withOAuth(withTimeout(withHelper(escaped, raw, notes), raw, notes), raw, notes);

  warnUnexpanded(server, notes);

  dropUnknown(raw, CLAUDE_KEYS, notes);

  return { server, notes };
};

const CURSOR_KEYS = ["type", "command", "args", "env", "cwd", "url", "headers", "envFile", "auth"];

const USER_HOME = `\${userHome}`;

const replaceHome = (field, value) => {
  const atStart = ["command", "cwd", "args"].includes(field) && /^\$\{userHome\}(?:[/\\]|$)/.test(value);
  const rest = atStart ? `~${value.slice(USER_HOME.length)}` : value;

  return rest.split(USER_HOME).join(home);
};

const convertCursorString = (notes) => (field, value) => {
  const env = value.replace(/\$\{env:([A-Za-z_][A-Za-z0-9_]*)\}/g, (whole, name) => {
    notes.push(`${field}: ${whole} became \${${name}}`);

    return `\${${name}}`;
  });
  const homed = env.includes(USER_HOME) ? replaceHome(field, env) : env;

  if (homed !== env) {
    notes.push(`${field}: \${userHome} became ${homed.startsWith("~") ? "~" : "the home directory"}`);
  }

  return homed.replace(/\$\{(?:pathSeparator|\/)\}/g, sep);
};

const convertCursor = (raw) => {
  const picked = pick(raw);

  if (typeof picked === "string") {
    return { skip: picked };
  }

  const workspace = strings(picked).find(([, value]) => /\$\{workspaceFolder(?:Basename)?\}/.test(value));

  if (workspace) {
    return {
      skip: `uses \${workspaceFolder} in ${workspace[0]}, which has no pi equivalent; add it by hand with a path (pi resolves a relative cwd against the session directory)`,
    };
  }

  const notes = [];
  const server = escapeCommands(mapStrings(picked, convertCursorString(notes)), notes);

  if (raw.envFile !== undefined) {
    notes.push("dropped envFile: pi does not read env files; put the variables in env or in your shell");
  }

  if (raw.auth !== undefined) {
    notes.push("dropped auth (OAuth client settings): sign in with /mcp");
  }

  warnUnexpanded(server, notes);

  dropUnknown(raw, CURSOR_KEYS, notes);

  return { server, notes };
};

const SOURCES = {
  claude: {
    label: "~/.claude.json (user scope)",
    path: join(home, ".claude.json"),
    linkable: [join(home, ".claude.json")],
    convert: convertClaude,
  },
  cursor: {
    label: "~/.cursor/mcp.json",
    path: join(home, ".cursor", "mcp.json"),
    linkable: [join(home, ".cursor"), join(home, ".cursor", "mcp.json")],
    convert: convertCursor,
  },
};

const mcpServers = (data) => {
  if (!isObject(data)) {
    return "expected a JSON object";
  }

  if (data.mcpServers === undefined) {
    return {};
  }

  return isObject(data.mcpServers) ? data.mcpServers : 'expected "mcpServers" to be an object';
};

const isLink = (path) => lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() === true;

const readSource = ({ path, linkable }) => {
  const link = linkable.find(isLink);

  if (link !== undefined) {
    return {
      problem: `${link} is a symbolic link, and a linked source may sit where a sandbox can write`,
    };
  }

  if (!existsSync(path)) {
    return {};
  }

  try {
    const servers = mcpServers(parseJson(readFileSync(path, "utf8")));

    return typeof servers === "string" ? { problem: `${path}: ${servers}` } : { servers };
  } catch (error) {
    return { problem: `cannot read ${path}: ${error.message}` };
  }
};

const candidatesOf = (sources) =>
  sources.flatMap((source) => {
    const { servers, problem } = readSource(source);

    if (problem !== undefined) {
      warn(`${problem}; its MCP servers were not imported`);
    }

    return Object.entries(servers ?? {}).map(([name, raw]) => ({
      name,
      raw,
      origin: source.label,
      convert: source.convert,
    }));
  });

const parsedTarget = (text, label) => {
  try {
    return parseJson(text);
  } catch (error) {
    throw new Error(`${label}: ${error.message}`);
  }
};

const readTarget = (path, label) => {
  const text = existsSync(path) ? readFileSync(path, "utf8") : "";
  const indent = /^([ \t]+)\S/m.exec(text)?.[1] || "  ";

  if (text.trim() === "") {
    return { config: {}, servers: {}, indent };
  }

  const config = parsedTarget(text, label);

  if (!isObject(config) || (config.mcpServers !== undefined && !isObject(config.mcpServers))) {
    throw new Error(`${label}: expected an object with an "mcpServers" object`);
  }

  return { config, servers: config.mcpServers ?? {}, indent };
};

const PROBE_MS = 1500;

const MAX_BODY = 64 * 1024;

const PROTOCOL_VERSION = "2025-03-26";

const STATELESS_VERSION = "2026-07-28";

const CLIENT_INFO = { name: "import-mcp", version: "1" };

const REQUEST_ID = 1;

const dial = (url, method, headers, limit, read, body) =>
  new Promise((resolve) => {
    const send = url.protocol === "https:" ? httpsRequest : httpRequest;
    const request = send(
      {
        host: url.hostname.replace(/^\[(.*)\]$/, "$1"),
        port: url.port,
        path: `${url.pathname}${url.search}`,
        method,
        agent: false,
        headers: { ...headers, Host: url.host },
      },
      (response) => read(response, settle),
    );
    const timer = setTimeout(() => settle(undefined), limit);

    function settle(value) {
      clearTimeout(timer);

      resolve(value);

      request.destroy();
    }

    request.on("error", () => settle(undefined));

    request.end(body);
  });

const parseOrUndefined = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const replied = (message) =>
  isObject(message) && message.id === REQUEST_ID && (isObject(message.result) || isObject(message.error));

const initialized = (message) =>
  isObject(message) &&
  message.id === REQUEST_ID &&
  isObject(message.result) &&
  typeof message.result.protocolVersion === "string" &&
  isObject(message.result.serverInfo);

const discovered = (message) =>
  isObject(message) &&
  message.id === REQUEST_ID &&
  isObject(message.result) &&
  isObject(message.result.capabilities) &&
  Array.isArray(message.result.supportedVersions) &&
  message.result.supportedVersions.includes(STATELESS_VERSION);

const rejected = ({ status, message }) =>
  isObject(message) &&
  message.jsonrpc === "2.0" &&
  isObject(message.error) &&
  typeof message.error.code === "number" &&
  typeof message.error.message === "string" &&
  (status === 400 || message.id === REQUEST_ID);

const eventData = (event) =>
  event
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).replace(/^ /, ""))
    .join("\n");

const firstMessage = (type, text, ended) => {
  if (!type.includes("text/event-stream")) {
    return ended ? (parseOrUndefined(text) ?? null) : undefined;
  }

  const events = text.replace(/\r\n?/g, "\n").split("\n\n");
  const hit = (ended ? events : events.slice(0, -1)).map(eventData).map(parseOrUndefined).find(replied);

  return hit ?? (ended ? null : undefined);
};

const readAnswer = (response, settle) => {
  if (response.statusCode !== 200 && response.statusCode !== 400) {
    settle(undefined);

    return;
  }

  const type = response.headers["content-type"] ?? "";
  const session = response.headers["mcp-session-id"];
  const answer = (message) => ({ status: response.statusCode, session, message });
  const chunks = [];

  response.on("data", (chunk) => {
    chunks.push(chunk);

    const text = Buffer.concat(chunks).toString("utf8");
    const message = firstMessage(type, text.slice(0, MAX_BODY), text.length >= MAX_BODY);

    if (message !== undefined) {
      settle(answer(message));
    }
  });

  response.on("end", () => settle(answer(firstMessage(type, Buffer.concat(chunks).toString("utf8"), true))));
};

const post = (url, limit, body, headers = {}) =>
  dial(
    url,
    "POST",
    { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers },
    limit,
    readAnswer,
    JSON.stringify({ jsonrpc: "2.0", id: REQUEST_ID, ...body }),
  );

const closeSession = (url, session, limit) =>
  dial(
    url,
    "DELETE",
    { "Mcp-Session-Id": session, "Mcp-Protocol-Version": PROTOCOL_VERSION },
    limit,
    (response, settle) => {
      response.resume();

      response.on("end", () => settle(true));
    },
  );

const INITIALIZE = {
  method: "initialize",
  params: { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: CLIENT_INFO },
};

const DISCOVER = {
  method: "server/discover",
  params: {
    _meta: {
      "io.modelcontextprotocol/protocolVersion": STATELESS_VERSION,
      "io.modelcontextprotocol/clientInfo": CLIENT_INFO,
      "io.modelcontextprotocol/clientCapabilities": {},
    },
  },
};

const answersMcp = async (url) => {
  const target = new URL(url);
  const started = Date.now();
  const answer = await post(target, PROBE_MS, INITIALIZE);

  if (answer !== undefined && rejected(answer)) {
    const found = await post(target, PROBE_MS - (Date.now() - started), DISCOVER, {
      "Mcp-Protocol-Version": STATELESS_VERSION,
      "Mcp-Method": "server/discover",
    });

    return found?.status === 200 && discovered(found.message);
  }

  if (answer?.status !== 200 || !initialized(answer.message)) {
    return false;
  }

  if (typeof answer.session === "string") {
    await closeSession(target, answer.session, PROBE_MS);
  }

  return true;
};

const firstAnswering = (urls) =>
  urls.reduce(
    async (found, url) => (await found) ?? ((await answersMcp(url).catch(() => false)) ? url : undefined),
    Promise.resolve(undefined),
  );

const workingUrls = async (urls) => {
  const hits = await Promise.all(urls.map(async (url) => [url, await firstAnswering(sseSiblings(url))]));

  return Object.fromEntries(hits.filter(([, hit]) => hit !== undefined));
};

const namespace = (name) => name.replace(/-/g, "_");

const SSE_UNSUPPORTED = "uses the legacy SSE transport, which pi does not support";

const sseSkip = (url) => {
  if (!isLoopbackSse(url)) {
    return `${SSE_UNSUPPORTED}; add it by hand at its streamable HTTP URL, often ${sibling(url, "mcp")}`;
  }

  const [mcp, stream] = sseSiblings(url);

  return `${SSE_UNSUPPORTED}, and nothing answered at ${mcp} or ${stream}; start the app with its MCP server on and install again`;
};

const step = (candidates, existing, label, working) => (result, candidate, index) => {
  const { name, origin, raw } = candidate;
  const skip = (reason, present = false) => ({
    ...result,
    skipped: [...result.skipped, { name, origin, reason, present }],
  });
  const first = candidates.findIndex((other) => other.name === name);

  if (first < index) {
    return skip(`also defined in ${candidates[first].origin}, which wins`);
  }

  if (!/^[A-Za-z0-9_-]+$/.test(name)) {
    return skip("pi server names use only letters, digits, _ and -");
  }

  const clash = existing.find((other) => namespace(other) === namespace(name));

  if (clash !== undefined) {
    return skip(
      clash === name
        ? `already in ${label}, left unchanged`
        : `pi treats it as the same server as "${clash}" in ${label}, left unchanged`,
      true,
    );
  }

  const twin = result.added.find((entry) => namespace(entry.name) === namespace(name));

  if (twin) {
    return skip(`pi treats it as the same server as "${twin.name}", imported above`);
  }

  const converted = isObject(raw) ? candidate.convert(raw) : { skip: "is not an object" };

  if ("skip" in converted) {
    return skip(converted.skip);
  }

  const sse = legacySse(raw) ? raw.url : undefined;
  const to = sse === undefined ? undefined : working[sse];

  if (sse !== undefined && to === undefined) {
    return skip(sseSkip(sse));
  }

  const moved = to === undefined ? [] : [`url ${sse} became ${to}, which answered as an MCP server`];
  const server = to === undefined ? converted.server : { ...converted.server, url: to };

  return {
    ...result,
    added: [...result.added, { name, origin, server, notes: [...converted.notes, ...moved] }],
  };
};

const plan = (candidates, existing, label, working) =>
  candidates.reduce(step(candidates, existing, label, working), { added: [], skipped: [] });

const write = (path, text) => {
  const target = existsSync(path) ? realpathSync(path) : path;
  const draft = `${target}.${process.pid}.tmp`;

  const mode = existsSync(target) ? statSync(target).mode & 0o777 : 0o600;

  mkdirSync(dirname(target), { recursive: true, mode: 0o700 });

  try {
    writeFileSync(draft, text, { mode, flag: "wx" });

    renameSync(draft, target);
  } catch (error) {
    if (error.code !== "EEXIST") {
      rmSync(draft, { force: true });
    }

    throw error;
  }
};

const importServers = async (path, sources) => {
  const candidates = candidatesOf(sources);

  if (candidates.length === 0) {
    return;
  }

  const label = tilde(path);
  const target = readTarget(path, label);
  const existing = Object.keys(target.servers).map(namespace);
  const sseUrls = candidates
    .filter(({ name, raw }) => !existing.includes(namespace(name)) && isObject(raw) && legacySse(raw))
    .map(({ raw }) => raw.url)
    .filter(isLoopbackSse);
  const result = plan(
    candidates,
    Object.keys(target.servers),
    label,
    await workingUrls([...new Set(sseUrls)]),
  );

  result.skipped
    .filter((skipped) => !skipped.present)
    .forEach(({ name, origin, reason }) => {
      say(`Skipped MCP server ${name} from ${origin}: ${reason}`);
    });

  if (result.added.length === 0) {
    return;
  }

  const servers = {
    ...target.servers,
    ...Object.fromEntries(result.added.map((entry) => [entry.name, entry.server])),
  };

  write(path, `${JSON.stringify({ ...target.config, mcpServers: servers }, null, target.indent)}\n`);

  const names = result.added.map((entry) => entry.name).join(", ");
  const origins = [...new Set(result.added.map((entry) => entry.origin))].join(", ");

  say(`Imported MCP servers ${names} from ${origins} into ${label}`);

  result.added
    .flatMap((entry) => entry.notes.map((note) => `  ${entry.name}: ${note}`))
    .forEach((line) => {
      say(line);
    });
};

const [path, ...chosen] = process.argv.slice(2);
const sourceIds = chosen.length === 0 ? Object.keys(SOURCES) : chosen;

if (path === undefined || sourceIds.some((id) => !Object.hasOwn(SOURCES, id))) {
  process.stderr.write(`usage: import-mcp.mjs <mcp.json> [${Object.keys(SOURCES).join("] [")}]\n`);

  process.exit(2);
}

try {
  await importServers(
    path,
    Object.entries(SOURCES)
      .filter(([id]) => sourceIds.includes(id))
      .map(([, source]) => source),
  );
} catch (error) {
  warn(`${error.message}; no MCP servers imported`);
}
