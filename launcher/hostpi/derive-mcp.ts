import { isAbsolute, join } from "node:path";
import { isPlainObject } from "../../shared/helpers/index.ts";
import { type HostMcpRoute, isSecretShapedValue } from "../shared/index.ts";
import type { ProviderCredentials } from "./derive-auth.ts";
import { type Endpoint, endpointOf, hasQueryCredential, strippedUrl } from "./endpoints.ts";
import { deriveHeaders } from "./headers.ts";
import { hostMcpRoute, routedNames } from "./host-mcp.ts";
import { objectOr } from "./json.ts";
import { isDisabledServer, isHttpServer, oauthTarget, providerAuthOf } from "./mcp-auth.ts";
import {
  type DeriveContext,
  mergeSections,
  noticeOnly,
  placeholderOf,
  rulesFor,
  type Section,
} from "./rules.ts";
import { isInertValue, isSecretFieldName, maskFields, placeholderNotice } from "./secret-fields.ts";
import type { JsonObject } from "./types.ts";

type ServerSection = Section<[string, unknown]> & { dropped?: boolean; route?: HostMcpRoute };

export type McpSection = Section<JsonObject> & { routes: HostMcpRoute[] };

const oauthSection = (
  context: DeriveContext,
  name: string,
  url: string,
  endpoints: Endpoint[],
): Section<JsonObject> => {
  const identity = `mcp:${name}:oauth`;
  const placeholder = placeholderOf(context, identity);

  return {
    value: { Authorization: `Bearer ${placeholder}` },
    rules: rulesFor(identity, endpoints, { placeholder, secret: { mcpOAuth: { server: name, url } } }),
    notices: [],
  };
};

const providerSection = (
  name: string,
  provider: string,
  endpoints: Endpoint[],
  credentials: ProviderCredentials,
): Section<JsonObject> => {
  const body = Object.hasOwn(credentials, provider) ? credentials[provider] : undefined;

  return body === undefined
    ? {
        value: {},
        rules: [],
        notices: [`mcp ${name}: auth.provider ${provider} has no host credential, so no rule`],
      }
    : { value: {}, rules: rulesFor(`mcp:${name}:auth`, endpoints, body), notices: [] };
};

const authSection = (
  context: DeriveContext,
  name: string,
  server: JsonObject,
  endpoints: Endpoint[],
  credentials: ProviderCredentials,
): Section<JsonObject> | undefined => {
  const provider = providerAuthOf(server);

  if (isDisabledServer(server)) {
    return undefined;
  }

  if (provider !== undefined) {
    return providerSection(name, provider, endpoints, credentials);
  }

  const target = oauthTarget(name, server);

  return target === undefined ? undefined : oauthSection(context, name, target, endpoints);
};

const httpServer = (
  context: DeriveContext,
  name: string,
  server: JsonObject,
  credentials: ProviderCredentials,
  routed: boolean,
): ServerSection => {
  const stripped = strippedUrl(`mcp ${name}`, `mcpServers.${name}.url`, server.url);
  const url = String(stripped.value);
  const result = endpointOf(url);
  const endpoints = "endpoint" in result ? [result.endpoint] : [];
  const { headers: _headers, ...original } = server;
  const rest = { ...original, url };
  const headers = deriveHeaders(
    context,
    {
      label: `mcp ${name}`,
      identity: `mcp:${name}`,
      file: join(context.agentDir, "mcp.json"),
      pointer: ["mcpServers", name, "headers"],
      endpoints,
    },
    server.headers,
  );

  const hosted = routed ? hostMcpRoute(name, server) : undefined;

  if (hosted !== undefined && "route" in hosted) {
    const local = { ...rest, url: hosted.url };
    const { host, port } = hosted.route.target;

    return {
      value: [name, headers.value === undefined ? local : { ...local, headers: headers.value }],
      rules: [],
      notices: [
        ...headers.notices,
        `mcp ${name}: the sandbox reaches ${host}:${port} on your Mac through egress.hostMcp`,
      ],
      route: hosted.route,
    };
  }

  const hostedNotices = hosted === undefined ? [] : [hosted.notice];

  if (!("endpoint" in result)) {
    const reason =
      "local" in result
        ? `${result.local} is a host-local or plain-http endpoint, not reachable from the sandbox`
        : "the url is not valid";

    return {
      value: [name, headers.value === undefined ? rest : { ...rest, headers: headers.value }],
      rules: [],
      notices: [...stripped.notices, ...hostedNotices, `mcp ${name}: ${reason}`, ...headers.notices],
    };
  }

  const bearer = authSection(context, name, server, endpoints, credentials);
  const extra = bearer === undefined || Object.keys(bearer.value).length === 0 ? undefined : bearer.value;
  const rules = isDisabledServer(server) ? [] : [...headers.rules, ...(bearer?.rules ?? [])];

  return {
    value: [
      name,
      headers.value === undefined && extra === undefined
        ? rest
        : { ...rest, headers: { ...headers.value, ...extra } },
    ],
    rules,
    notices: [...stripped.notices, ...hostedNotices, ...headers.notices, ...(bearer?.notices ?? [])],
  };
};

const isSecretEnvValue = (variable: string, value: unknown) =>
  typeof value === "string" &&
  !isInertValue(value) &&
  (value.includes("${") ||
    value.startsWith("!") ||
    isSecretFieldName(variable) ||
    isSecretShapedValue(value));

const FLAG_WITH_VALUE = /^(--?[A-Za-z0-9][A-Za-z0-9_.-]*)=(.*)$/s;

const BARE_FLAG = /^--?([A-Za-z0-9][A-Za-z0-9_.-]*)$/;

const isSecretFlag = (arg: unknown) => {
  const name = typeof arg === "string" ? BARE_FLAG.exec(arg)?.[1] : undefined;

  return name !== undefined && isSecretFieldName(name);
};

const stdioArg = (context: DeriveContext, name: string, args: unknown[], index: number) => {
  const arg = args[index];

  if (typeof arg !== "string") {
    return { value: arg, notices: [] };
  }

  const placeholder = placeholderOf(context, `mcp:${name}:arg:${index}`);

  if (index > 0 && isSecretFlag(args[index - 1]) && !arg.startsWith("-") && !isInertValue(arg)) {
    return { value: placeholder, notices: [placeholderNotice(`mcp ${name}`, `args[${index}]`)] };
  }

  const flag = FLAG_WITH_VALUE.exec(arg);
  const flagName = flag?.[1] ?? "";
  const flagValue = flag?.[2] ?? "";

  if (flag !== null && isSecretFieldName(flagName.replace(/^-+/, "")) && !isInertValue(flagValue)) {
    return { value: `${flagName}=${placeholder}`, notices: [placeholderNotice(`mcp ${name}`, flagName)] };
  }

  return isSecretShapedValue(flag === null ? arg : flagValue)
    ? {
        value: flag === null ? placeholder : `${flagName}=${placeholder}`,
        notices: [placeholderNotice(`mcp ${name}`, `args[${index}]`)],
      }
    : { value: arg, notices: [] };
};

const serverArgs = (context: DeriveContext, name: string, args: unknown): Section<JsonObject> => {
  if (!Array.isArray(args)) {
    return noticeOnly({});
  }

  const masked = args.map((_, index) => stdioArg(context, name, args, index));

  return noticeOnly({ args: masked.map((arg) => arg.value) }, ...masked.flatMap((arg) => arg.notices));
};

const serverEnv = (context: DeriveContext, name: string, env: unknown): Section<JsonObject> => {
  if (!isPlainObject(env)) {
    return noticeOnly({});
  }

  const entries = Object.entries(env);
  const secret = entries
    .filter(([variable, value]) => isSecretEnvValue(variable, value))
    .map(([variable]) => variable);
  const masked = entries.map(([variable, value]) => [
    variable,
    secret.includes(variable) ? placeholderOf(context, `mcp:${name}:env:${variable}`) : value,
  ]);

  return noticeOnly(
    { env: Object.fromEntries(masked) },
    ...secret.map((variable) => placeholderNotice(`mcp ${name}`, variable)),
  );
};

const maskedServer = (context: DeriveContext, name: string, server: JsonObject): Section<JsonObject> => {
  const { args, env, ...fields } = server;
  const { values, ...rest } = mergeSections([
    maskFields(
      context,
      {
        label: `mcp ${name}`,
        identity: `mcp:${name}`,
        file: join(context.agentDir, "mcp.json"),
        pointer: ["mcpServers", name],
        endpoints: [],
      },
      fields,
    ),
    serverArgs(context, name, args),
    serverEnv(context, name, env),
  ]);

  return { ...rest, value: Object.assign({}, ...values) };
};

const hostPathNotices = (name: string, server: JsonObject) =>
  (["command", "cwd"] as const).flatMap((field) => {
    const value = server[field];

    return typeof value === "string" && isAbsolute(value)
      ? [`mcp ${name}: ${field} ${value} is a host path, which the sandbox may not have`]
      : [];
  });

const serverSection = (
  context: DeriveContext,
  name: string,
  server: unknown,
  credentials: ProviderCredentials,
  routed: Set<string>,
): ServerSection => {
  if (!isPlainObject(server)) {
    return { value: [name, server], rules: [], notices: [] };
  }

  if (isHttpServer(server) && hasQueryCredential(server.url)) {
    return {
      value: [name, undefined],
      rules: [],
      notices: [`mcp ${name}: the url carries a credential in its query string; add a header rule instead`],
      dropped: true,
    };
  }

  if (isHttpServer(server)) {
    const { url, headers, oauth: _oauth, ...fields } = server;
    const masked = maskedServer(context, name, fields);
    const section = httpServer(
      context,
      name,
      { ...masked.value, url, headers },
      credentials,
      routed.has(name),
    );

    return { ...section, notices: [...section.notices, ...masked.notices] };
  }

  const masked = maskedServer(context, name, server);

  return {
    value: [name, masked.value],
    rules: [],
    notices: [...hostPathNotices(name, server), ...masked.notices],
  };
};

export const deriveMcp = (
  context: DeriveContext,
  mcp: JsonObject,
  credentials: ProviderCredentials,
  hostMcp: string[],
): McpSection => {
  const servers = objectOr(mcp.mcpServers);
  const file = join(context.agentDir, "mcp.json");
  const opted = routedNames(servers, hostMcp, file);
  const sections = Object.entries(servers).map(([name, server]) =>
    serverSection(context, name, server, credentials, opted.routed),
  );
  const kept = sections.filter((section) => section.dropped !== true);
  const merged = mergeSections(kept);

  const { mcpServers: _servers, ...fields } = mcp;
  const masked = maskFields(
    context,
    { label: "mcp.json", identity: "mcp.json", file, pointer: [], endpoints: [] },
    fields,
  );

  return {
    value: { ...masked.value, mcpServers: Object.fromEntries(merged.values) },
    notices: [...masked.notices, ...opted.notices, ...sections.flatMap((section) => section.notices)],
    rules: merged.rules,
    routes: kept.flatMap((section) => (section.route === undefined ? [] : [section.route])),
  };
};
