import { isPlainObject } from "../../helpers/index.ts";
import { HOST_MCP_TARGETS, type HostMcpRoute, hostMcpName } from "../shared/index.ts";
import { isDisabledServer } from "./mcp-auth.ts";
import type { JsonObject } from "./types.ts";

export type HostMcpResult = { url: string; route: HostMcpRoute } | { notice: string };

const notLocal = (name: string) =>
  `mcp ${name}: egress.hostMcp names it, but its url is not plain http on localhost, 127.0.0.1 or [::1], so egress.hostMcp does not apply to it`;

const localUrl = (url: unknown) => {
  const parsed = typeof url === "string" && URL.canParse(url) ? new URL(url) : undefined;

  return parsed?.protocol === "http:" &&
    HOST_MCP_TARGETS.includes(parsed.hostname) &&
    parsed.username === "" &&
    parsed.password === ""
    ? parsed
    : undefined;
};

export const hostMcpRoute = (name: string, server: JsonObject): HostMcpResult => {
  if (isDisabledServer(server)) {
    return { notice: `mcp ${name}: egress.hostMcp names it, but it is disabled` };
  }

  const url = localUrl(server.url);

  if (url === undefined) {
    return { notice: notLocal(name) };
  }

  const route = {
    name,
    host: hostMcpName(name),
    path: url.pathname,
    target: { host: url.hostname, port: Number(url.port) || 80 },
  };

  return { url: `http://${route.host}${url.pathname}${url.search}`, route };
};

const hasUrl = (server: unknown) => isPlainObject(server) && typeof server.url === "string";

export const routedNames = (servers: JsonObject, opted: string[], mcpFile: string) => {
  const names = [...new Set(opted)];
  const present = names.filter((name) => Object.hasOwn(servers, name));
  const urlServers = present.filter((name) => hasUrl(servers[name]));
  const firstOf = (name: string) =>
    urlServers.find((other) => hostMcpName(other) === hostMcpName(name)) ?? name;
  const routed = urlServers.filter((name) => firstOf(name) === name);
  const notices = [
    ...names
      .filter((name) => !present.includes(name))
      .map((name) => `mcp ${name}: egress.hostMcp names it, but ${mcpFile} has no such server`),
    ...present.filter((name) => !urlServers.includes(name)).map(notLocal),
    ...urlServers
      .filter((name) => firstOf(name) !== name)
      .map(
        (name) =>
          `mcp ${name}: egress.hostMcp names it and "${firstOf(name)}", which share the sandbox name ${hostMcpName(name)}; only "${firstOf(name)}" is reached`,
      ),
  ];

  return { routed: new Set(routed), notices };
};
