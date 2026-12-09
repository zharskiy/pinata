import { type ChildProcess, spawn } from "node:child_process";
import net from "node:net";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readTextOrUndefined } from "../../../shared/helpers/index.ts";
import { tempDir } from "../support/temp-dir.ts";

const FORWARDER = fileURLToPath(new URL("../../image/forwarder.mjs", import.meta.url));

const addresses = Object.values(networkInterfaces()).flatMap((entries) => entries ?? []);

const hasIpv6Loopback = addresses.some((entry) => entry.address === "::1");

const upstreamHost = addresses.find((entry) => entry.family === "IPv4" && !entry.internal)?.address;

const cleanups: Array<() => void> = [];

afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => {
    cleanup();
  });
});

const listening = (server: net.Server, host: string, port = 0) =>
  new Promise<number>((resolve, reject) => {
    server.once("error", reject);

    server.listen({ host, port }, () => resolve((server.address() as net.AddressInfo).port));
  });

const echoUpstream = async (host: string) => {
  const accepted: net.Socket[] = [];
  const server = net.createServer((socket) => {
    accepted.push(socket);

    socket.pipe(socket);
  });
  const port = await listening(server, host);

  cleanups.push(() => server.close());

  return { port, accepted };
};

const exitOf = (child: ChildProcess) => new Promise<number | null>((resolve) => child.on("exit", resolve));

const statusOf = (path: string) =>
  vi.waitFor(
    async () => {
      const text = await readTextOrUndefined(path);

      expect(text).toBeDefined();

      return text as string;
    },
    { interval: 20, timeout: 5000 },
  );

const startForwarder = async (host: string, ports: number[]) => {
  const status = join(tempDir("forwarder"), "status");
  const child = spawn(process.execPath, [FORWARDER, status, host, ...ports.map(String)], { stdio: "ignore" });
  const exited = exitOf(child);

  cleanups.push(() => child.kill());

  return { status: await statusOf(status), exited };
};

type Forwarder = Awaited<ReturnType<typeof startForwarder>>;

const LOOPBACKS = ["127.0.0.1", "::1"];

const PORT_ATTEMPTS = 5;

const bindable = (host: string, port: number) =>
  new Promise<boolean>((resolve) => {
    const server = net.createServer();

    server.once("error", () => resolve(false));

    server.listen({ host, port }, () => server.close(() => resolve(true)));
  });

const freeOn = async (port: number, hosts: string[]) =>
  (await Promise.all(hosts.map((host) => bindable(host, port)))).every(Boolean);

const busyOn = (status: string, hosts: string[]) =>
  status.includes("EADDRINUSE") && hosts.some((host) => status.includes(` on ${host}: `));

const unusedPort = async (host: string) => {
  const probe = net.createServer();
  const port = await listening(probe, host);

  await new Promise((resolve) => probe.close(resolve));

  return port;
};

interface FreshPort<T> {
  host: string;
  reserve: () => Promise<T>;
  free: string[];
}

const forwardOnFreshPort = async <T extends { port: number }>(
  fresh: FreshPort<T>,
  attempt = 1,
  lastStatus = "",
): Promise<T & { forwarder: Forwarder }> => {
  if (attempt > PORT_ATTEMPTS) {
    throw new Error(
      `no port was free on ${fresh.free.join(" and ")} in ${PORT_ATTEMPTS} attempts; the forwarder last reported: ${JSON.stringify(lastStatus)}`,
    );
  }

  const reserved = await fresh.reserve();
  const forwarder = (await freeOn(reserved.port, fresh.free))
    ? await startForwarder(fresh.host, [reserved.port])
    : undefined;

  if (forwarder !== undefined && !busyOn(forwarder.status, fresh.free)) {
    return { ...reserved, forwarder };
  }

  return forwardOnFreshPort(fresh, attempt + 1, forwarder?.status ?? lastStatus);
};

const roundTrip = (host: string, port: number) =>
  new Promise<string>((resolve, reject) => {
    const socket = net.connect({ host, port }, () => socket.end("ping"));
    const chunks: Buffer[] = [];

    socket.on("data", (chunk: Buffer) => chunks.push(chunk));

    socket.on("end", () => resolve(Buffer.concat(chunks).toString()));

    socket.on("error", reject);
  });

describe("the services forwarder", () => {
  it.skipIf(upstreamHost === undefined || !hasIpv6Loopback)(
    "forwards each connection on 127.0.0.1 and ::1 to the same port of the services host, one upstream per connection",
    async () => {
      const { forwarder, ...upstream } = await forwardOnFreshPort({
        host: upstreamHost ?? "",
        reserve: () => echoUpstream(upstreamHost ?? ""),
        free: LOOPBACKS,
      });

      expect(forwarder.status).toBe("");
      expect(await roundTrip("127.0.0.1", upstream.port)).toBe("ping");
      expect(await roundTrip("::1", upstream.port)).toBe("ping");
      expect(await roundTrip("127.0.0.1", upstream.port)).toBe("ping");
      expect(upstream.accepted).toHaveLength(3);
    },
  );

  it("fails and names the port when it cannot listen on it", async () => {
    const { port, forwarder } = await forwardOnFreshPort({
      host: "127.0.0.1",
      reserve: async () => {
        const taken = net.createServer();
        const port = await listening(taken, "127.0.0.1");

        cleanups.push(() => taken.close());

        return { port };
      },
      free: hasIpv6Loopback ? ["::1"] : [],
    });

    expect(forwarder.status).toContain(`port ${port} on 127.0.0.1: `);
    expect(await forwarder.exited).toBe(1);
  });

  it.skipIf(upstreamHost === undefined || !hasIpv6Loopback)(
    "closes the client when nothing listens on the services host",
    async () => {
      const { port, forwarder } = await forwardOnFreshPort({
        host: upstreamHost ?? "",
        reserve: async () => ({ port: await unusedPort(upstreamHost ?? "") }),
        free: LOOPBACKS,
      });

      expect(forwarder.status).toBe("");
      expect(await roundTrip("127.0.0.1", port).catch(() => "closed")).toMatch(/^(closed|)$/);
    },
  );
});
