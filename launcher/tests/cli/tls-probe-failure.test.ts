import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";

const unreadable = Buffer.from("not a certificate");
const stdin = 0;
const request = JSON.stringify({ host: "example.test", port: 443, trusts: ["default"], timeoutMs: 1_000 });

vi.mock("node:fs", async (original) => {
  const fs = await original<typeof import("node:fs")>();
  const readFileSync = (...args: Parameters<typeof fs.readFileSync>) =>
    args[0] === stdin ? request : fs.readFileSync(...args);

  return { ...fs, readFileSync };
});

vi.mock("node:tls", () => ({
  rootCertificates: [],
  connect: () => {
    const secure = Object.assign(new EventEmitter(), {
      authorized: true,
      authorizationError: undefined,
      setTimeout: () => undefined,
      destroy: () => undefined,
      getPeerCertificate: () => ({ raw: unreadable, fingerprint256: "AA", issuerCertificate: undefined }),
    });

    setImmediate(() => secure.emit("secureConnect"));

    return secure;
  },
}));

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the TLS probe", () => {
  it("reports a peer certificate it cannot re-read as its failure line", async () => {
    const lines: string[] = [];

    vi.spyOn(console, "log").mockImplementation((line: string) => {
      lines.push(line);
    });

    await import("../../cli/commands/tls-probe.ts");

    await vi.waitFor(() => expect(lines).toHaveLength(1));

    expect(JSON.parse(lines[0] ?? "")).toEqual({ failure: "ERR_OSSL_PEM_NO_START_LINE" });
  });
});
