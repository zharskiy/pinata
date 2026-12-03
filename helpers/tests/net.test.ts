import { once } from "node:events";
import { type AddressInfo, connect, createServer, Socket } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { connectedWithin } from "../index.ts";

const servers: ReturnType<typeof createServer>[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
});

const listening = async () => {
  const server = createServer((socket) => socket.end());

  servers.push(server);

  server.listen(0, "127.0.0.1");

  await once(server, "listening");

  return (server.address() as AddressInfo).port;
};

describe("connectedWithin", () => {
  it("gives the socket once it connects", async () => {
    const port = await listening();
    const socket = await connectedWithin(connect({ host: "127.0.0.1", port }), "local", 5000);

    expect(socket.remotePort).toBe(port);

    socket.destroy();
  });

  it("names the peer when it does not connect in time and destroys the socket", async () => {
    const socket = new Socket();

    await expect(connectedWithin(socket, "the peer", 10)).rejects.toThrow(
      "the peer did not accept the connection in time",
    );
    expect(socket.destroyed).toBe(true);
  });

  it("passes on a connection error", async () => {
    const port = await listening();

    await new Promise((done) => servers.splice(0)[0]?.close(done));

    await expect(connectedWithin(connect({ host: "127.0.0.1", port }), "local", 5000)).rejects.toMatchObject({
      code: "ECONNREFUSED",
    });
  });
});
