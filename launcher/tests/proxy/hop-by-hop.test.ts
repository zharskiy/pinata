import type { IncomingHttpHeaders } from "node:http";
import { describe, expect, it } from "vitest";
import { isEndToEnd } from "../../proxy/hop-by-hop.ts";

const forwarded = (names: string[], connection?: string, keepUpgrade?: boolean) =>
  names.filter(isEndToEnd(connection === undefined ? {} : { connection }, keepUpgrade));

describe("isEndToEnd", () => {
  it("drops the fixed hop-by-hop set in any case and keeps end-to-end headers", () => {
    expect(
      forwarded([
        "Connection",
        "keep-alive",
        "TE",
        "trailer",
        "Transfer-Encoding",
        "upgrade",
        "content-type",
        "authorization",
      ]),
    ).toEqual(["content-type", "authorization"]);
  });

  it("drops every proxy- header, which addresses the proxy and not the origin", () => {
    expect(
      forwarded([
        "proxy-connection",
        "Proxy-Authorization",
        "proxy-authenticate",
        "proxy-authentication-info",
        "proxy-agent",
        "proxy-status",
        "x-proxy-kept",
      ]),
    ).toEqual(["x-proxy-kept"]);
  });

  it("drops every header the Connection header names", () => {
    expect(forwarded(["x-hop", "X-Other", "x-kept"], "close, X-Hop ,x-other")).toEqual(["x-kept"]);
  });

  it("drops the headers named in a Connection header that came as a list", () => {
    const headers = { connection: ["close, X-One", "x-two"] } as unknown as IncomingHttpHeaders;

    expect(["x-one", "x-two", "x-kept"].filter(isEndToEnd(headers))).toEqual(["x-kept"]);
  });

  it("drops the headers named in repeated Connection headers as node joins them", () => {
    expect(forwarded(["x-one", "x-two", "x-kept"], "keep-alive, x-one, X-Two")).toEqual(["x-kept"]);
  });

  it("keeps Connection and Upgrade on an upgrade while still dropping the other named headers", () => {
    expect(forwarded(["connection", "upgrade", "x-hop", "te", "x-kept"], "Upgrade, x-hop", true)).toEqual([
      "connection",
      "upgrade",
      "x-kept",
    ]);
  });

  it("leaves the Host header to each path", () => {
    expect(forwarded(["host"])).toEqual(["host"]);
  });
});
