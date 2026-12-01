import { describe, expect, it } from "vitest";
import { parseEgressSettings } from "../../proxy/files.ts";

const base = { allow: [], deny: [], privateHosts: [], derivedHosts: [] };

const route = {
  name: "jetbrains",
  host: "jetbrains.mcp.pinata.internal",
  path: "/stream",
  target: { host: "localhost", port: 64342 },
};

describe("egress.json host MCP routes", () => {
  it("reads a valid route and treats a file without routes as none", () => {
    expect(parseEgressSettings({ ...base, hostMcp: [route] })?.hostMcp).toEqual([route]);
    expect(parseEgressSettings(base)?.hostMcp).toEqual([]);
  });

  it.each([
    ["a host outside the suffix", { ...route, host: "example.com" }],
    ["a host that is not the name's", { ...route, host: "other.mcp.pinata.internal" }],
    ["an upper-case host", { ...route, host: "JETBRAINS.mcp.pinata.internal" }],
    ["a name with a dot", { ...route, name: "a.b", host: "a.b.mcp.pinata.internal" }],
    ["a target that is not loopback", { ...route, target: { host: "10.0.0.1", port: 1 } }],
    ["an unbracketed IPv6 target", { ...route, target: { host: "::1", port: 1 } }],
    ["port 0", { ...route, target: { host: "localhost", port: 0 } }],
    ["a port above 65535", { ...route, target: { host: "localhost", port: 65536 } }],
    ["a fractional port", { ...route, target: { host: "localhost", port: 1.5 } }],
    ["no path", { ...route, path: undefined }],
    ["a relative path", { ...route, path: "stream" }],
    ["a path with a query", { ...route, path: "/stream?x=1" }],
    ["a path with a fragment", { ...route, path: "/stream#x" }],
    ["a path with a space", { ...route, path: "/a b" }],
    ["a path with a control character", { ...route, path: "/a\r\nX: y" }],
  ])("refuses the whole file for %s", (_label, bad) => {
    expect(parseEgressSettings({ ...base, hostMcp: [route, bad] })).toBeUndefined();
  });

  it("refuses routes that are not a list", () => {
    expect(parseEgressSettings({ ...base, hostMcp: route })).toBeUndefined();
  });
});
