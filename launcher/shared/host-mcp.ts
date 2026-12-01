export interface HostMcpRoute {
  name: string;
  host: string;
  path: string;
  target: { host: string; port: number };
}

const HOST_MCP_SUFFIX = "mcp.pinata.internal";

export const HOST_MCP_NAME = /^[A-Za-z0-9_-]{1,63}$/;

export const HOST_MCP_TARGETS = ["localhost", "127.0.0.1", "[::1]"];

export const isHostMcpPath = (path: unknown): path is string =>
  typeof path === "string" && /^\/[!-~]*$/.test(path) && !/[?#]/.test(path);

export const hostMcpName = (server: string) => `${server.toLowerCase()}.${HOST_MCP_SUFFIX}`;

export const dialHost = (host: string) => host.replace(/^\[(.*)\]$/, "$1");
