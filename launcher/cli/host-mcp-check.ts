import { connect } from "node:net";
import { dialHost, type HostMcpRoute } from "../shared/index.ts";

const HOST_MCP_CHECK_MS = 300;

const answers = (route: HostMcpRoute, limit: number) =>
  new Promise<boolean>((resolve) => {
    const socket = connect({ host: dialHost(route.target.host), port: route.target.port });

    const settle = (open: boolean) => {
      clearTimeout(timer);

      socket.destroy();

      resolve(open);
    };

    const timer = setTimeout(() => settle(false), limit);

    socket.once("connect", () => settle(true));

    socket.once("error", () => settle(false));
  });

const targetOf = (route: HostMcpRoute) => `${route.target.host}:${route.target.port}`;

export const checkHostMcp = async (routes: HostMcpRoute[], mcpFile: string, limit = HOST_MCP_CHECK_MS) => {
  const open = await Promise.all(routes.map((route) => answers(route, limit)));

  return routes.map((route, index) =>
    open[index]
      ? `mcp ${route.name}: the sandbox reaches ${targetOf(route)} on your Mac through egress.hostMcp`
      : `mcp ${route.name}: nothing answers on ${targetOf(route)} on your Mac; start the IDE with its MCP server on, or fix the server's url in ${mcpFile} (the next launch applies it)`,
  );
};
