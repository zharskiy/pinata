import {
  createServer,
  request as httpRequest,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { Socket } from "node:net";
import type { Duplex } from "node:stream";
import { dialHost, type HostMcpRoute } from "../shared/index.ts";
import type { Denials, RecordAccess } from "./denials.ts";
import { rawReply, sendJson, statusLine } from "./replies.ts";

interface HostMcpOptions {
  denials: Denials;
  record: RecordAccess;
  ownPort: () => number;
  current: (host: string) => Promise<HostMcpRoute | undefined>;
  waitMs?: number;
}

const RULE = "host-mcp";

const REFUSED = "host-mcp.refused";

const MAX_REQUESTS = 64;

const WAIT_MS = 10_000;

const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "proxy-connection",
]);

const REQUEST_ONLY = new Set(["host", "origin", "referer", "forwarded", "expect"]);

const connectionTokens = (headers: IncomingHttpHeaders) =>
  new Set(
    String(headers.connection ?? "")
      .split(",")
      .map((token) => token.trim().toLowerCase())
      .filter((token) => token !== ""),
  );

const isHopByHop = (name: string, tokens: Set<string>) =>
  HOP_BY_HOP.has(name) || tokens.has(name) || name.startsWith("proxy-");

const forwardedRequestHeaders = (headers: IncomingHttpHeaders, route: HostMcpRoute) => {
  const tokens = connectionTokens(headers);
  const kept = Object.entries(headers).filter(
    ([name]) => !isHopByHop(name, tokens) && !REQUEST_ONLY.has(name) && !name.startsWith("x-forwarded-"),
  );

  return { ...Object.fromEntries(kept), host: `${route.target.host}:${route.target.port}` };
};

const returnedHeaders = (headers: IncomingHttpHeaders) => {
  const tokens = connectionTokens(headers);

  return Object.fromEntries(Object.entries(headers).filter(([name]) => !isHopByHop(name, tokens)));
};

const pathOf = (url: string | undefined) => {
  if (url?.startsWith("/") === true) {
    return url;
  }

  const absolute = url !== undefined && URL.canParse(url) ? new URL(url) : undefined;

  return absolute?.protocol === "http:" ? `${absolute.pathname}${absolute.search}` : undefined;
};

const targetOf = (route: HostMcpRoute) => `${route.target.host}:${route.target.port}`;

const sameRoute = (one: HostMcpRoute, other: HostMcpRoute) =>
  one.name === other.name &&
  one.path === other.path &&
  one.target.host === other.target.host &&
  one.target.port === other.target.port;

const deadUpstream = (route: HostMcpRoute) =>
  `${targetOf(route)} on your Mac did not answer; start the IDE with its MCP server on, or fix the server's url in mcp.json on your Mac`;

export const createHostMcp = (options: HostMcpOptions) => {
  const routes = new WeakMap<Socket, HostMcpRoute>();
  const waits = new WeakMap<Socket, NodeJS.Timeout>();
  const busy = new Map<Socket | string, number>();

  const refuseRaw = (socket: Duplex, error: string) => {
    socket.end(rawReply(statusLine(403), { error }));
  };

  const refuse = (
    response: ServerResponse,
    route: HostMcpRoute,
    status: number,
    error: string,
    extra: Record<string, string> = {},
  ) => {
    options.denials.note(route.host, { rule: REFUSED, reason: error }, { port: 80 });

    sendJson(response, status, { error }, extra);
  };

  const wait = (socket: Socket) => {
    clearTimeout(waits.get(socket));

    waits.set(socket, setTimeout(() => socket.destroy(), options.waitMs ?? WAIT_MS).unref());
  };

  const hold = (key: Socket | string, response: ServerResponse, done: () => void = () => undefined) => {
    busy.set(key, (busy.get(key) ?? 0) + 1);

    response.once("close", () => {
      const left = (busy.get(key) ?? 1) - 1;

      if (left === 0) {
        busy.delete(key);
      } else {
        busy.set(key, left);
      }

      done();
    });
  };

  const forward = async (request: IncomingMessage, response: ServerResponse, route: HostMcpRoute) => {
    const path = pathOf(request.url);

    if (path === undefined) {
      sendJson(response, 400, { error: "the request needs an origin-form path" });

      return;
    }

    const current = await options.current(route.host);

    if (current === undefined || !sameRoute(current, route)) {
      refuse(response, route, 403, `egress.hostMcp no longer routes it to ${targetOf(route)}`, {
        connection: "close",
      });

      return;
    }

    if (path.split("?")[0] !== route.path) {
      refuse(response, route, 403, `only its url's path ${route.path} is forwarded`);

      return;
    }

    if ((busy.get(route.host) ?? 0) >= MAX_REQUESTS) {
      refuse(response, route, 429, `more than ${MAX_REQUESTS} requests at once`);

      return;
    }

    hold(route.host, response);

    if (request.headers.upgrade !== undefined) {
      sendJson(response, 403, { error: "upgrades are not forwarded" });

      return;
    }

    if (route.target.port === options.ownPort()) {
      sendJson(response, 502, { error: `${targetOf(route)} is the proxy itself` });

      return;
    }

    const counts = { in: 0, out: 0 };
    const upstream = httpRequest({
      host: dialHost(route.target.host),
      port: route.target.port,
      method: request.method,
      path,
      headers: forwardedRequestHeaders(request.headers, route),
      agent: false,
    });

    const log = () => {
      options.record({
        host: route.host,
        decision: "allow",
        rule: RULE,
        reason: targetOf(route),
        bytesIn: counts.in,
        bytesOut: counts.out,
      });
    };

    upstream.on("response", (answer) => {
      response.writeHead(answer.statusCode ?? 502, answer.statusMessage, returnedHeaders(answer.headers));

      response.flushHeaders();

      answer.on("data", (chunk: Buffer) => {
        counts.in += chunk.length;
      });

      answer.on("error", () => response.destroy());

      answer.on("aborted", () => response.destroy());

      answer.on("end", log);

      answer.pipe(response);
    });

    upstream.on("error", (error) => {
      if (response.headersSent) {
        response.destroy();

        return;
      }

      if (response.destroyed) {
        return;
      }

      options.denials.note(
        route.host,
        { rule: RULE, reason: `${targetOf(route)} did not answer` },
        { port: 80 },
      );

      options.record({
        host: route.host,
        decision: "deny",
        rule: RULE,
        reason: `${targetOf(route)}: ${error.message}`,
        bytesIn: 0,
        bytesOut: counts.out,
      });

      sendJson(response, 502, { error: deadUpstream(route) });
    });

    response.on("close", () => {
      if (!response.writableFinished) {
        upstream.destroy();
      }
    });

    request.on("data", (chunk: Buffer) => {
      counts.out += chunk.length;
    });

    request.on("error", () => upstream.destroy());

    request.pipe(upstream);
  };

  const server = createServer({ requestTimeout: 0 }, (request, response) => {
    const socket = request.socket;
    const route = routes.get(socket);

    if (route === undefined) {
      response.destroy();

      return;
    }

    clearTimeout(waits.get(socket));

    hold(socket, response, () => {
      if (!busy.has(socket) && !socket.destroyed) {
        wait(socket);
      }
    });

    forward(request, response, route).catch(() => {
      if (!response.headersSent) {
        sendJson(response, 400, { error: "the request could not be forwarded" });
      }
    });
  });

  server.on("upgrade", (_request: IncomingMessage, socket: Duplex) => {
    refuseRaw(socket, "upgrades are not forwarded");
  });

  server.on("connect", (_request: IncomingMessage, socket: Duplex) => {
    refuseRaw(socket, "CONNECT is not forwarded");
  });

  server.on("clientError", (_error, socket: Duplex) => {
    socket.destroy();
  });

  const serve = (socket: Socket, route: HostMcpRoute, head: Buffer) => {
    routes.set(socket, route);

    if (head.length > 0) {
      socket.unshift(head);
    }

    socket.setNoDelay(true);

    socket.once("close", () => clearTimeout(waits.get(socket)));

    wait(socket);

    server.emit("connection", socket);
  };

  const close = () => {
    server.closeAllConnections();
  };

  return { serve, close };
};
