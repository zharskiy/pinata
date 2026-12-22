import { createServer as createHttpsServer, type Server } from "node:https";
import type { TLSSocket } from "node:tls";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { CredentialRule } from "../../config/index.ts";
import type { LauncherCa } from "../../proxy/tls-ca.ts";
import { fileTempDir } from "../support/temp-dir.ts";
import {
  closeServer,
  fakeResolver,
  listen,
  openCa,
  portOf,
  startTestProxy,
  type TestProxy,
} from "./harness.ts";
import { secureTunnel } from "./proxy-client.ts";

const HOST = "api.test";

const RULES: CredentialRule[] = [
  { id: "api", host: HOST, placeholder: "pinata-0123456789abcdef01234567", secret: { env: "API" } },
];

const state: {
  stateDir: string;
  ca: LauncherCa;
  upstream: Server;
  connections: number;
  proxies: TestProxy[];
} = {
  stateDir: "",
  ca: undefined as unknown as LauncherCa,
  upstream: undefined as unknown as Server,
  connections: 0,
  proxies: [],
};

beforeAll(async () => {
  state.stateDir = fileTempDir("proxy");
  state.ca = await openCa(state.stateDir);
  state.upstream = createHttpsServer(await state.ca.ephemeralLeaf(HOST), (_request, response) => {
    response.writeHead(200, { "content-type": "text/plain", "content-length": "2" });

    response.end("ok");
  });

  state.upstream.on("secureConnection", () => {
    state.connections += 1;
  });

  await listen(state.upstream);
}, 30_000);

afterEach(async () => {
  await Promise.all(state.proxies.splice(0).map((test) => test.proxy.close()));

  state.connections = 0;
});

afterAll(async () => {
  await closeServer(state.upstream);
});

const proxyWith = async () => {
  const test = await startTestProxy({
    stateDir: state.stateDir,
    policy: { allow: [HOST] },
    ca: state.ca,
    rules: RULES,
    resolver: fakeResolver({ api: "secret" }).resolver,
    ports: () => ({ [`${HOST}:443`]: portOf(state.upstream) }),
  });

  state.proxies.push(test);

  return test;
};

const exchange = (secure: TLSSocket, path: string) =>
  new Promise<string>((resolve) => {
    const chunks: Buffer[] = [];

    const onData = (chunk: Buffer) => {
      chunks.push(chunk);

      const text = Buffer.concat(chunks).toString("utf8");

      if (text.endsWith("\r\n\r\nok")) {
        secure.off("data", onData);

        resolve(text);
      }
    };

    secure.on("data", onData);

    secure.write(`GET ${path} HTTP/1.1\r\nHost: ${HOST}\r\n\r\n`);
  });

const tunnelFor = (test: TestProxy) =>
  secureTunnel(test.proxy.port, `${HOST}:443`, HOST, state.ca.certPem, test.token);

const twoRequests = async (test: TestProxy) => {
  const one = await tunnelFor(test);

  await exchange(one, "/one");

  await exchange(one, "/two");

  one.destroy();
};

describe("upstream connections of a terminated host", () => {
  it("reuses one upstream connection for two requests on one client connection", async () => {
    await twoRequests(await proxyWith());

    expect(state.connections).toBe(1);
  });
});
