import { isAbsolute, join } from "node:path";
import { isPlainObject } from "../../shared/helpers/index.ts";
import type { CredentialRule } from "../config/index.ts";
import type { HostMcpRoute } from "../shared/index.ts";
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
import { isInertValue, isSecretFieldName, isSecretValue, maskFields } from "./secret-fields.ts";
import type { JsonObject } from "./types.ts";

type ServerSection = Section<[string, unknown]> & { dropped?: boolean; route?: HostMcpRoute };

interface MaskedField {
  field: string;
  placeholder: string;
}

type MaskedSection = Section<JsonObject> & { masked: MaskedField[] };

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
  (value.includes("${") || value.startsWith("!") || isSecretFieldName(variable) || isSecretValue(value));

const FLAG_WITH_VALUE = /^(--?[A-Za-z0-9][A-Za-z0-9_.-]*)=(.*)$/s;

const BARE_FLAG = /^--?([A-Za-z0-9][A-Za-z0-9_.-]*)$/;

const isSecretFlag = (arg: unknown) => {
  const name = typeof arg === "string" ? BARE_FLAG.exec(arg)?.[1] : undefined;

  return name !== undefined && isSecretFieldName(name);
};

const stdioArg = (context: DeriveContext, name: string, args: unknown[], index: number) => {
  const arg = args[index];

  if (typeof arg !== "string") {
    return { value: arg, masked: [] };
  }

  const placeholder = placeholderOf(context, `mcp:${name}:arg:${index}`);

  if (index > 0 && isSecretFlag(args[index - 1]) && !arg.startsWith("-") && !isInertValue(arg)) {
    return { value: placeholder, masked: [{ field: String(args[index - 1]), placeholder }] };
  }

  const flag = FLAG_WITH_VALUE.exec(arg);
  const flagName = flag?.[1] ?? "";
  const flagValue = flag?.[2] ?? "";

  if (flag !== null && isSecretFieldName(flagName.replace(/^-+/, "")) && !isInertValue(flagValue)) {
    return { value: `${flagName}=${placeholder}`, masked: [{ field: flagName, placeholder }] };
  }

  if (!isSecretValue(flag === null ? arg : flagValue)) {
    return { value: arg, masked: [] };
  }

  return {
    value: flag === null ? placeholder : `${flagName}=${placeholder}`,
    masked: [{ field: flag === null ? `args[${index}]` : flagName, placeholder }],
  };
};

const serverArgs = (context: DeriveContext, name: string, args: unknown): MaskedSection => {
  if (!Array.isArray(args)) {
    return { ...noticeOnly({}), masked: [] };
  }

  const masked = args.map((_, index) => stdioArg(context, name, args, index));

  return {
    ...noticeOnly({ args: masked.map((arg) => arg.value) }),
    masked: masked.flatMap((arg) => arg.masked),
  };
};

const serverEnv = (context: DeriveContext, name: string, env: unknown): MaskedSection => {
  if (!isPlainObject(env)) {
    return { ...noticeOnly({}), masked: [] };
  }

  const entries = Object.entries(env).map(([variable, value]) => ({
    variable,
    value,
    placeholder: placeholderOf(context, `mcp:${name}:env:${variable}`),
    secret: isSecretEnvValue(variable, value),
  }));

  return {
    ...noticeOnly({
      env: Object.fromEntries(
        entries.map((entry) => [entry.variable, entry.secret ? entry.placeholder : entry.value]),
      ),
    }),
    masked: entries
      .filter((entry) => entry.secret)
      .map((entry) => ({ field: entry.variable, placeholder: entry.placeholder })),
  };
};

const maskedServer = (context: DeriveContext, name: string, server: JsonObject): MaskedSection => {
  const { args, env, ...fields } = server;
  const argsSection = serverArgs(context, name, args);
  const envSection = serverEnv(context, name, env);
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
    argsSection,
    envSection,
  ]);

  return {
    ...rest,
    value: Object.assign({}, ...values),
    masked: [...argsSection.masked, ...envSection.masked],
  };
};

const uncoveredNotice = (name: string, masked: MaskedField[], rules: CredentialRule[]) => {
  const covered = new Set(
    rules.flatMap((rule) => (rule.placeholder === undefined ? [] : [rule.placeholder])),
  );
  const fields = masked.filter((item) => !covered.has(item.placeholder)).map((item) => item.field);

  return fields.length === 0
    ? []
    : [
        `mcp ${name}: will likely fail in the sandbox: ${fields.join(", ")} ${fields.length === 1 ? "is" : "are"} masked there; add credentials.rules for the host it calls`,
      ];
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
  rules: CredentialRule[],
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
  const failing = isDisabledServer(server) ? [] : uncoveredNotice(name, masked.masked, rules);

  return {
    value: [name, masked.value],
    rules: [],
    notices: [...hostPathNotices(name, server), ...masked.notices, ...failing],
  };
};

export const deriveMcp = (
  context: DeriveContext,
  mcp: JsonObject,
  credentials: ProviderCredentials,
  hostMcp: string[],
  manual: CredentialRule[],
): McpSection => {
  const servers = objectOr(mcp.mcpServers);
  const file = join(context.agentDir, "mcp.json");
  const opted = routedNames(servers, hostMcp, file);
  const sections = Object.entries(servers).map(([name, server]) =>
    serverSection(context, name, server, credentials, opted.routed, manual),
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
