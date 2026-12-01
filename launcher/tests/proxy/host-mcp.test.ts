import { mkdir, rename, writeFile } from "node:fs/promises";
import {
  createServer,
  request as httpRequest,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import { type AddressInfo, createServer as createNetServer } from "node:net";
import { dirname } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { LauncherCa } from "../../proxy/tls-ca.ts";
import { type HostMcpRoute, stateLayout } from "../../shared/index.ts";
import {
  createStateDir,
  openCa,
  removeDir,
  settingsOf,
  startTestProxy,
  type TestProxy,
  waitFor,
} from "./harness.ts";
import { openConnect, plainGet, readRest } from "./proxy-client.ts";

const listen = (server: Server) =>
  new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));

const portOf = (server: Server) => (server.address() as AddressInfo).port;

const closeServer = (server: Server | undefined) =>
  new Promise<void>((resolve) => {
    server?.closeAllConnections();

    if (server === undefined || !server.listening) {
      resolve();

      return;
    }

    server.close(() => resolve());
  });

interface Seen {
  method?: string;
  url?: string;
  headers: IncomingHttpHeaders;
  body: string;
}

type Handler = (request: IncomingMessage, response: ServerResponse, seen: Seen) => void;

const routeTo = (name: string, port: number, host = "localhost", path = "/stream"): HostMcpRoute => ({
  name,
  host: `${name}.mcp.pinata.internal`,
  path,
  target: { host, port },
});

const state = {
  stateDir: "",
  ca: undefined as LauncherCa | undefined,
  proxy: undefined as TestProxy | undefined,
  upstream: undefined as Server | undefined,
  seen: [] as Seen[],
  handler: ((_request, response) => response.end("ok")) as Handler,
  closed: [] as string[],
};

const proxyPort = () => state.proxy?.proxy.port ?? 0;

const token = () => state.proxy?.token ?? "";

const WAIT_MS = 400;

const writeEgress = async (hostMcp: HostMcpRoute[], deny: string[] = []) => {
  const path = stateLayout(state.stateDir).proxy.egress;

  await mkdir(dirname(path), { recursive: true });

  await writeFile(`${path}.tmp`, JSON.stringify(settingsOf({ allow: [], deny }, { hostMcp })));

  await rename(`${path}.tmp`, path);
};

const startProxy = async (hostMcp: HostMcpRoute[]) => {
  state.proxy = await startTestProxy({
    stateDir: state.stateDir,
    policy: { allow: [] },
    ca: state.ca,
    hostMcp,
    hostMcpWaitMs: WAIT_MS,
  });
};

const tunnel = async (name = "jetbrains") => {
  const reply = await openConnect(proxyPort(), `${name}.mcp.pinata.internal:80`, token());

  return reply;
};

interface Sent {
  method?: string;
  path: string;
  headers?: Record<string, string>;
  body?: string;
}

const send = async (sent: Sent, name = "jetbrains") => {
  const reply = await tunnel(name);

  expect(reply.status).toBe(200);

  reply.socket.resume();

  return new Promise<{ response: IncomingMessage; body: string }>((resolve, reject) => {
    const request = httpRequest(
      {
        method: sent.method ?? "GET",
        path: sent.path,
        headers: sent.headers,
        setHost: sent.headers?.host === undefined,
        createConnection: () => reply.socket,
      },
      (response) => {
        const chunks: Buffer[] = [];

        response.on("data", (chunk: Buffer) => chunks.push(chunk));

        response.on("end", () => resolve({ response, body: Buffer.concat(chunks).toString("utf8") }));
      },
    );

    request.once("error", reject);

    request.end(sent.body);
  });
};

const rawExchange = async (text: string, name = "jetbrains") => {
  const reply = await tunnel(name);

  reply.socket.write(text);

  return readRest(reply.socket);
};

const denialsSince = async (since: number) => {
  const reply = await plainGet(proxyPort(), `/denials?since=${since}`, "127.0.0.1", token());

  return JSON.parse(reply.body).denials as { host: string; port: number; rule: string; reason: string }[];
};

const closedPort = async () => {
  const probe = createNetServer();

  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));

  const port = (probe.address() as { port: number }).port;

  await new Promise((resolve) => probe.close(resolve));

  return port;
};

beforeAll(async () => {
  state.stateDir = await createStateDir();

  state.ca = await openCa(state.stateDir);

  state.upstream = createServer((request, response) => {
    const chunks: Buffer[] = [];

    request.on("data", (chunk: Buffer) => chunks.push(chunk));

    request.on("end", () => {
      const seen = {
        method: request.method,
        url: request.url,
        headers: request.headers,
        body: Buffer.concat(chunks).toString("utf8"),
      };

      state.seen.push(seen);

      state.handler(request, response, seen);
    });

    request.on("close", () => state.closed.push(request.url ?? ""));
  });

  await listen(state.upstream);

  await startProxy([routeTo("jetbrains", portOf(state.upstream))]);
});

afterEach(async () => {
  state.seen = [];

  state.closed = [];

  state.handler = (_request, response) => response.end("ok");

  await writeEgress([routeTo("jetbrains", portOf(state.upstream as Server))]);
});

afterAll(async () => {
  await state.proxy?.proxy.close();

  await closeServer(state.upstream);

  await removeDir(state.stateDir);
});

describe("host MCP routes", () => {
  it("forwards a POST to the route's target with a loopback Host and no Origin or proxy headers", async () => {
    state.handler = (_request, response) => {
      response.writeHead(201, { "content-type": "application/json", "mcp-session-id": "s-1" });

      response.end('{"result":1}');
    };

    const { response, body } = await send({
      method: "POST",
      path: "/stream?x=1",
      headers: {
        "content-type": "application/json",
        origin: "http://evil.example",
        referer: "http://evil.example/page",
        "proxy-authorization": "Basic Zm9v",
        "x-forwarded-host": "evil.example",
        forwarded: "host=evil.example",
        "mcp-session-id": "s-0",
        "x-kept": "yes",
      },
      body: '{"method":"initialize"}',
    });
    const seen = state.seen[0];

    expect(response.statusCode).toBe(201);
    expect(body).toBe('{"result":1}');
    expect(response.headers["mcp-session-id"]).toBe("s-1");
    expect(seen).toMatchObject({ method: "POST", url: "/stream?x=1", body: '{"method":"initialize"}' });
    expect(seen?.headers.host).toBe(`localhost:${portOf(state.upstream as Server)}`);
    expect(seen?.headers["mcp-session-id"]).toBe("s-0");
    expect(seen?.headers["x-kept"]).toBe("yes");
    expect(
      Object.keys(seen?.headers ?? {}).filter((name) =>
        ["origin", "referer", "forwarded", "proxy-authorization", "x-forwarded-host"].includes(name),
      ),
    ).toEqual([]);
  });

  it("never lets a foreign Host or an absolute URL choose the destination or reach the upstream", async () => {
    const answer = await rawExchange(
      "GET http://evil.example:9/stream?q=1 HTTP/1.1\r\nHost: evil.example:9\r\nConnection: close\r\n\r\n",
    );

    expect(answer).toMatch(/^HTTP\/1\.1 200/);
    expect(state.seen).toHaveLength(1);
    expect(state.seen[0]?.url).toBe("/stream?q=1");
    expect(state.seen[0]?.headers.host).toBe(`localhost:${portOf(state.upstream as Server)}`);
    expect(JSON.stringify(state.seen[0]?.headers)).not.toContain("evil.example");
  });

  it("does not follow an upstream redirect", async () => {
    state.handler = (_request, response) => {
      response.writeHead(302, { location: "http://127.0.0.1:1/elsewhere" });

      response.end();
    };

    const { response } = await send({ path: "/stream" });

    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe("http://127.0.0.1:1/elsewhere");
    expect(state.seen).toHaveLength(1);
  });

  it("streams server-sent events frame by frame", async () => {
    state.handler = (_request, response) => {
      response.writeHead(200, { "content-type": "text/event-stream" });

      response.write("data: one\n\n");

      setTimeout(() => response.write("data: two\n\n"), 150);

      setTimeout(() => response.end("data: three\n\n"), 300);
    };

    const reply = await tunnel();

    reply.socket.resume();

    const frames = await new Promise<{ at: number; text: string }[]>((resolve, reject) => {
      const start = Date.now();
      const request = httpRequest({ path: "/stream", createConnection: () => reply.socket }, (response) => {
        const seen: { at: number; text: string }[] = [];

        response.on("data", (chunk: Buffer) => seen.push({ at: Date.now() - start, text: chunk.toString() }));

        response.on("end", () => resolve(seen));
      });

      request.once("error", reject);

      request.end();
    });

    expect(frames.map((frame) => frame.text).join("")).toBe("data: one\n\ndata: two\n\ndata: three\n\n");
    expect(frames[0]?.text).toBe("data: one\n\n");
    expect((frames.at(-1)?.at ?? 0) - (frames[0]?.at ?? 0)).toBeGreaterThanOrEqual(250);
  });

  it("tears down the upstream request when the client goes away", async () => {
    state.handler = (_request, response) => {
      response.writeHead(200, { "content-type": "text/event-stream" });

      response.write("data: open\n\n");
    };

    const reply = await tunnel();

    reply.socket.resume();

    await new Promise<void>((resolve) => {
      const request = httpRequest(
        { path: "/stream?hold", createConnection: () => reply.socket },
        (response) => {
          response.once("data", () => resolve());
        },
      );

      request.on("error", () => undefined);

      request.end();
    });

    reply.socket.destroy();

    await waitFor(() => (state.closed.includes("/stream?hold") ? true : undefined));
  });

  it("drops the client when the upstream goes away mid-stream", async () => {
    state.handler = (request, response) => {
      response.writeHead(200, { "content-type": "text/event-stream" });

      response.write("data: open\n\n");

      setTimeout(() => request.socket.destroy(), 50);
    };

    const reply = await tunnel();

    reply.socket.write("GET /stream?cut HTTP/1.1\r\nHost: x\r\n\r\n");

    const text = await readRest(reply.socket);

    expect(text).toContain("data: open");
  });

  it("answers 502 and records a host-mcp denial when nothing listens on the target", async () => {
    const port = await closedPort();

    await writeEgress([routeTo("jetbrains", port)]);

    const since = Date.now();
    const { response, body } = await send({ path: "/stream" });

    expect(response.statusCode).toBe(502);
    expect(JSON.parse(body).error).toBe(
      `localhost:${port} on your Mac did not answer; start the IDE with its MCP server on, or fix the server's url in mcp.json on your Mac`,
    );
    expect(await denialsSince(since)).toContainEqual(
      expect.objectContaining({ host: "jetbrains.mcp.pinata.internal", port: 80, rule: "host-mcp" }),
    );
  });

  it("refuses an unrouted name under the suffix as plain HTTP and records it", async () => {
    const since = Date.now();
    const reply = await openConnect(proxyPort(), "other.mcp.pinata.internal:80", token());

    reply.socket.destroy();

    expect(reply.status).toBe(403);
    expect(await denialsSince(since)).toContainEqual(
      expect.objectContaining({ host: "other.mcp.pinata.internal", port: 80, rule: "plain-http" }),
    );
  });

  it.each([443, 8080])("leaves a routed name on port %i to the egress policy", async (port) => {
    const since = Date.now();
    const reply = await openConnect(proxyPort(), `jetbrains.mcp.pinata.internal:${port}`, token());

    reply.socket.destroy();

    expect(await denialsSince(since)).toContainEqual(
      expect.objectContaining({ host: "jetbrains.mcp.pinata.internal", port, rule: "egress.allow" }),
    );
    expect(state.seen).toEqual([]);
  });

  it("refuses an Upgrade request", async () => {
    const answer = await rawExchange(
      "GET /ws HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n",
    );

    expect(answer).toMatch(/^HTTP\/1\.1 403/);
    expect(answer).toContain("upgrades are not forwarded");
    expect(state.seen).toEqual([]);
  });

  it("refuses a CONNECT inside the tunnel", async () => {
    const answer = await rawExchange("CONNECT 127.0.0.1:22 HTTP/1.1\r\nHost: 127.0.0.1:22\r\n\r\n");

    expect(answer).toMatch(/^HTTP\/1\.1 403/);
    expect(answer).toContain("CONNECT is not forwarded");
  });

  it("does not forward to the proxy's own port", async () => {
    await writeEgress([routeTo("jetbrains", proxyPort(), "127.0.0.1")]);

    const { response } = await send({ path: "/stream" });

    expect(response.statusCode).toBe(502);
  });

  it("reaches a new port once egress.json names it", async () => {
    const other = createServer((_request, response) => response.end("moved"));

    await listen(other);

    try {
      await writeEgress([routeTo("jetbrains", portOf(other))]);

      const { body } = await send({ path: "/stream" });

      expect(body).toBe("moved");
    } finally {
      await closeServer(other);
    }
  });

  it("keeps the last good routes when egress.json names a route outside the suffix", async () => {
    expect((await send({ path: "/stream" })).body).toBe("ok");

    const path = stateLayout(state.stateDir).proxy.egress;
    const bad = settingsOf(
      { allow: [] },
      {
        hostMcp: [
          { name: "jetbrains", host: "example.com", path: "/stream", target: { host: "localhost", port: 1 } },
        ],
      },
    );

    await writeFile(`${path}.tmp`, JSON.stringify(bad));

    await rename(`${path}.tmp`, path);

    const { body } = await send({ path: "/stream" });

    expect(body).toBe("ok");
  });

  it.each([
    ["removed", async () => writeEgress([])],
    ["moved to another port", async () => writeEgress([routeTo("jetbrains", await closedPort())])],
    [
      "moved to another path",
      async () => writeEgress([routeTo("jetbrains", portOf(state.upstream as Server), "localhost", "/mcp")]),
    ],
    [
      "denied",
      async () =>
        writeEgress([routeTo("jetbrains", portOf(state.upstream as Server))], ["mcp.pinata.internal"]),
    ],
  ])("refuses and closes a tunnel opened before its route was %s", async (_label, change) => {
    const reply = await tunnel();
    const rest = readRest(reply.socket);

    reply.socket.write("GET /stream HTTP/1.1\r\nHost: x\r\n\r\n");

    await waitFor(() => (state.seen.length === 1 ? true : undefined));

    await change();

    const since = Date.now();

    reply.socket.write("GET /stream HTTP/1.1\r\nHost: x\r\n\r\n");

    const text = await rest;

    expect(text).toMatch(/^HTTP\/1\.1 200/);
    expect(text).toMatch(/HTTP\/1\.1 403[\s\S]*egress\.hostMcp no longer routes it to localhost:/);
    expect(state.seen).toHaveLength(1);
    expect(await denialsSince(since)).toContainEqual(
      expect.objectContaining({ host: "jetbrains.mcp.pinata.internal", port: 80, rule: "host-mcp.refused" }),
    );
  });

  it("refuses a CONNECT to a routed name that egress.deny covers", async () => {
    await writeEgress([routeTo("jetbrains", portOf(state.upstream as Server))], ["mcp.pinata.internal"]);

    const since = Date.now();
    const reply = await tunnel();

    reply.socket.destroy();

    expect(reply.status).toBe(403);
    expect(await denialsSince(since)).toContainEqual(
      expect.objectContaining({ host: "jetbrains.mcp.pinata.internal", port: 80, rule: "egress.deny" }),
    );
    expect(state.seen).toEqual([]);
  });

  it.each(["/", "/stream/", "/streams", "/mcp", "/Stream", "/a/../stream", "/%73tream"])(
    "forwards only the url's own path, not %s",
    async (path) => {
      const since = Date.now();
      const answer = await rawExchange(`GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`);

      expect(answer).toMatch(/^HTTP\/1\.1 403/);
      expect(answer).toContain("only its url's path /stream is forwarded");
      expect(state.seen).toEqual([]);
      expect(await denialsSince(since)).toContainEqual(
        expect.objectContaining({ host: "jetbrains.mcp.pinata.internal", rule: "host-mcp.refused" }),
      );
    },
  );

  it("forwards the url's own path with any query, for POST, GET and DELETE", async () => {
    const methods = ["POST", "GET", "DELETE"];
    const answers = await Promise.all(methods.map((method) => send({ method, path: "/stream?s=1" })));

    expect(answers.map(({ response }) => response.statusCode)).toEqual([200, 200, 200]);
    expect(state.seen.map((seen) => seen.method).sort()).toEqual([...methods].sort());
  });

  it("closes a tunnel that sends no request within the wait, but keeps a slow stream open", async () => {
    state.handler = (_request, response) => {
      response.writeHead(200, { "content-type": "text/event-stream" });

      response.write("data: one\n\n");

      setTimeout(() => response.end("data: two\n\n"), WAIT_MS * 3);
    };

    const idle = await tunnel();
    const partial = await tunnel();
    const streaming = await tunnel();
    const started = Date.now();
    const idleClosed = readRest(idle.socket);
    const partialClosed = readRest(partial.socket);
    const streamed = readRest(streaming.socket);

    partial.socket.write("GET /stream HTTP/1.1\r\nHost: x\r\n");

    streaming.socket.write("GET /stream HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n");

    expect(await idleClosed).toBe("");
    expect(await partialClosed).toBe("");
    expect(Date.now() - started).toBeLessThan(WAIT_MS * 3);
    expect(await streamed).toMatch(/data: one\n\n[\s\S]*data: two\n\n/);
  });

  it("closes a kept-alive tunnel once its last request is done and it stays idle", async () => {
    const reply = await tunnel();
    const rest = readRest(reply.socket);

    reply.socket.write("GET /stream HTTP/1.1\r\nHost: x\r\n\r\n");

    expect(await rest).toMatch(/^HTTP\/1\.1 200[\s\S]*ok$/);
  });

  it("answers 429 beyond the per-route limit of requests at once and serves again after", async () => {
    const held: ServerResponse[] = [];

    state.handler = (_request, response) => {
      held.push(response);

      response.writeHead(200, { "content-type": "text/event-stream" });

      response.write("data: open\n\n");
    };

    const streams = await Promise.all(
      Array.from({ length: 64 }, async () => {
        const reply = await tunnel();

        reply.socket.write("GET /stream HTTP/1.1\r\nHost: x\r\n\r\n");

        return reply.socket;
      }),
    );

    await waitFor(() => (held.length === 64 ? true : undefined));

    const since = Date.now();
    const refused = await rawExchange("GET /stream HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n");

    expect(refused).toMatch(/^HTTP\/1\.1 429/);
    expect(refused).toContain("more than 64 requests at once");
    expect(await denialsSince(since)).toContainEqual(
      expect.objectContaining({ host: "jetbrains.mcp.pinata.internal", rule: "host-mcp.refused" }),
    );

    streams.forEach((socket) => {
      socket.destroy();
    });

    await waitFor(() => (state.closed.length === 64 ? true : undefined));

    state.handler = (_request, response) => response.end("ok");

    expect((await send({ path: "/stream" })).body).toBe("ok");
  });

  it("dials an IPv6 target without brackets and sends it bracketed in Host", async () => {
    const six = createServer((request, response) => response.end(request.headers.host));
    const bound = await new Promise<boolean>((resolve) => {
      six.once("error", () => resolve(false));

      six.listen(0, "::1", () => resolve(true));
    });

    if (!bound) {
      return;
    }

    try {
      await writeEgress([routeTo("jetbrains", portOf(six), "[::1]")]);

      const { body } = await send({ path: "/stream" });

      expect(body).toBe(`[::1]:${portOf(six)}`);
    } finally {
      await closeServer(six);
    }
  });
});
