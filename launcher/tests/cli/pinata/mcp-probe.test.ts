import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { createServer as createTcpServer } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { probeMcp, workingUrls } from "../../../cli/pinata/mcp-probe.ts";

const RESULT = {
  jsonrpc: "2.0",
  id: 1,
  result: {
    protocolVersion: "2025-03-26",
    capabilities: { tools: { listChanged: true } },
    serverInfo: { name: "Test MCP Server", version: "1" },
  },
};

type Seen = { method?: string; url?: string; headers: IncomingMessage["headers"]; body: string };

type Handler = (request: IncomingMessage, response: ServerResponse) => void;

const servers: Server[] = [];

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise((resolve) => {
          server.closeAllConnections();
          server.close(resolve);
        }),
    ),
  );
});

const upstream = async (handler: Handler, host = "127.0.0.1") => {
  const seen: Seen[] = [];
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];

    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      seen.push({
        method: request.method,
        url: request.url,
        headers: request.headers,
        body: Buffer.concat(chunks).toString(),
      });
      handler(request, response);
    });
  });

  servers.push(server);

  await new Promise<void>((resolve) => server.listen(0, host, resolve));

  return { seen, port: (server.address() as AddressInfo).port };
};

const json = (response: ServerResponse, body: unknown, headers: Record<string, string> = {}) => {
  response.writeHead(200, { "Content-Type": "application/json", ...headers });
  response.end(JSON.stringify(body));
};

const at =
  (paths: Record<string, Handler>): Handler =>
  (request, response) => {
    const handler = paths[request.url ?? ""];

    if (handler === undefined) {
      response.writeHead(404).end();

      return;
    }

    handler(request, response);
  };

const answer: Handler = (_request, response) => json(response, RESULT);

const DISCOVERED = {
  jsonrpc: "2.0",
  id: 1,
  result: { supportedVersions: ["2026-07-28"], capabilities: { tools: { listChanged: true } } },
};

const rejectWith = (response: ServerResponse, status: number, code: number) => {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(
    JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code, message: "Unsupported protocol version" } }),
  );
};

const loopbackSix = await new Promise<boolean>((resolve) => {
  const probe = createTcpServer();

  probe.once("error", () => resolve(false));

  probe.listen(0, "::1", () => probe.close(() => resolve(true)));
});

const closedPort = async () => {
  const probe = createTcpServer();

  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));

  const { port } = probe.address() as AddressInfo;

  await new Promise((resolve) => probe.close(resolve));

  return port;
};

describe("the MCP probe", () => {
  it("finds the /stream sibling of a local /sse url that answers initialize as JSON", async () => {
    const { port } = await upstream(at({ "/stream": answer }));
    const sse = `http://127.0.0.1:${port}/sse`;

    expect(await workingUrls([sse])).toEqual({ [sse]: `http://127.0.0.1:${port}/stream` });
  });

  it("accepts an initialize answer sent as an event stream", async () => {
    const { port } = await upstream((_request, response) => {
      response.writeHead(200, { "Content-Type": "text/event-stream" });
      response.write(`event: message\ndata: ${JSON.stringify(RESULT)}\n\n`);
    });

    expect(await probeMcp(`http://127.0.0.1:${port}/mcp`)).toBe(true);
  });

  it("reads past a priming event and a notification to the initialize answer", async () => {
    const { port } = await upstream((_request, response) => {
      response.writeHead(200, { "Content-Type": "text/event-stream" });
      response.write("id: 0\r\ndata:\r\n\r\n");
      response.write(`data: ${JSON.stringify({ jsonrpc: "2.0", method: "notifications/message" })}\n\n`);
      response.write(`data: ${JSON.stringify({ ...RESULT, id: 7 })}\n\n`);
      response.write(`event: message\ndata: ${JSON.stringify(RESULT)}`);
      setTimeout(() => response.write("\n\n"), 50);
    });

    expect(await probeMcp(`http://127.0.0.1:${port}/mcp`)).toBe(true);
  });

  it("rejects a 200 that is not an MCP initialize answer", async () => {
    const bodies: [string, string][] = [
      ["application/json", '{"ok":true}'],
      ["text/html", "<html><body>hello</body></html>"],
      ["application/json", JSON.stringify({ result: { protocolVersion: "2025-03-26" } })],
      ["application/json", JSON.stringify({ ...RESULT, id: 2 })],
    ];
    const { port } = await upstream((request, response) => {
      const [type, body] = bodies[Number(request.url?.slice(1))];

      response.writeHead(200, { "Content-Type": type });
      response.end(body);
    });

    expect(
      await Promise.all(bodies.map((_, index) => probeMcp(`http://127.0.0.1:${port}/${index}`))),
    ).toEqual([false, false, false, false]);
  });

  it("tries /stream when /mcp is not found", async () => {
    const { port, seen } = await upstream(at({ "/stream": answer }));
    const sse = `http://127.0.0.1:${port}/sse`;

    expect(await workingUrls([sse])).toEqual({ [sse]: `http://127.0.0.1:${port}/stream` });
    expect(seen.map((each) => each.url)).toEqual(["/mcp", "/stream"]);
  });

  it("prefers /mcp when both answer", async () => {
    const { port, seen } = await upstream(at({ "/mcp": answer, "/stream": answer }));
    const sse = `http://127.0.0.1:${port}/sse`;

    expect(await workingUrls([sse])).toEqual({ [sse]: `http://127.0.0.1:${port}/mcp` });
    expect(seen.map((each) => each.url)).toEqual(["/mcp"]);
  });

  it("finds nothing at once on a closed port", async () => {
    const started = Date.now();

    expect(await workingUrls([`http://127.0.0.1:${await closedPort()}/sse`])).toEqual({});
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("gives up on a server that never answers within the limit", async () => {
    const { port } = await upstream(() => undefined);
    const started = Date.now();

    expect(await workingUrls([`http://127.0.0.1:${port}/sse`], 200)).toEqual({});
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("sends one initialize with the url's own Host, then closes the session it opened", async () => {
    const { port, seen } = await upstream((request, response) => {
      if (request.method === "DELETE") {
        response.writeHead(200).end();

        return;
      }

      json(response, RESULT, { "mcp-session-id": "session-1" });
    });

    expect(await probeMcp(`http://127.0.0.1:${port}/stream`)).toBe(true);
    expect(seen.map((each) => [each.method, each.url])).toEqual([
      ["POST", "/stream"],
      ["DELETE", "/stream"],
    ]);
    expect(seen[0].headers.host).toBe(`127.0.0.1:${port}`);
    expect(seen[0].headers.accept).toBe("application/json, text/event-stream");
    expect(JSON.parse(seen[0].body)).toMatchObject({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-03-26", clientInfo: { name: "pinata" } },
    });
    expect(seen[1].headers["mcp-session-id"]).toBe("session-1");
  });

  it("still counts a server whose session close fails", async () => {
    const { port } = await upstream((request, response) => {
      if (request.method === "DELETE") {
        response.destroy();

        return;
      }

      json(response, RESULT, { "mcp-session-id": "session-1" });
    });

    expect(await probeMcp(`http://127.0.0.1:${port}/stream`)).toBe(true);
  });

  it("counts a stateless server that rejects initialize and answers server/discover", async () => {
    const { port, seen } = await upstream((request, response) => {
      if (request.headers["mcp-method"] === "server/discover") {
        json(response, DISCOVERED);

        return;
      }

      rejectWith(response, 400, -32022);
    });

    expect(await probeMcp(`http://127.0.0.1:${port}/mcp`)).toBe(true);
    expect(seen.map((each) => JSON.parse(each.body).method)).toEqual(["initialize", "server/discover"]);
    expect(seen[1].headers["mcp-protocol-version"]).toBe("2026-07-28");
    expect(seen[1].headers["mcp-session-id"]).toBeUndefined();
    expect(JSON.parse(seen[1].body)).toMatchObject({
      params: { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } },
    });
  });

  it("counts a server/discover answer sent as an event stream after an initialize error answered with 200", async () => {
    const { port } = await upstream((request, response) => {
      if (request.headers["mcp-method"] === "server/discover") {
        response.writeHead(200, { "Content-Type": "text/event-stream" });
        response.write(`data: ${JSON.stringify(DISCOVERED)}\n\n`);

        return;
      }

      rejectWith(response, 200, -32601);
    });

    expect(await probeMcp(`http://127.0.0.1:${port}/mcp`)).toBe(true);
  });

  it("does not count a server that rejects initialize and fails server/discover", async () => {
    const answers = [
      (response: ServerResponse) => rejectWith(response, 400, -32601),
      (response: ServerResponse) =>
        json(response, { ...DISCOVERED, result: { supportedVersions: ["2025-11-25"], capabilities: {} } }),
      (response: ServerResponse) => response.writeHead(404).end(),
    ];
    const { port } = await upstream((request, response) => {
      if (request.headers["mcp-method"] !== "server/discover") {
        rejectWith(response, 400, -32022);

        return;
      }

      answers[Number(request.url?.slice(1))](response);
    });

    expect(
      await Promise.all(answers.map((_, index) => probeMcp(`http://127.0.0.1:${port}/${index}`))),
    ).toEqual([false, false, false]);
  });

  it("asks nothing more of a server whose initialize fails without a JSON-RPC rejection", async () => {
    const failures: Handler[] = [
      (_request, response) => response.writeHead(400, { "Content-Type": "text/plain" }).end("Bad Request"),
      (_request, response) => rejectWith(response, 500, -32022),
      (_request, response) => rejectWith(response, 401, -32022),
      (_request, response) =>
        json(response, { jsonrpc: "2.0", id: 2, error: { code: -32022, message: "no" } }),
    ];
    const { port, seen } = await upstream((request, response) =>
      failures[Number(request.url?.slice(1))](request, response),
    );

    expect(
      await Promise.all(failures.map((_, index) => probeMcp(`http://127.0.0.1:${port}/${index}`))),
    ).toEqual([false, false, false, false]);
    expect(seen.map((each) => JSON.parse(each.body).method)).toEqual(failures.map(() => "initialize"));
  });

  it.skipIf(!loopbackSix)("dials an IPv6 loopback url without its brackets", async () => {
    const { port, seen } = await upstream(at({ "/mcp": answer }), "::1");
    const sse = `http://[::1]:${port}/sse`;

    expect(await workingUrls([sse])).toEqual({ [sse]: `http://[::1]:${port}/mcp` });
    expect(seen[0].headers.host).toBe(`[::1]:${port}`);
  });
});
