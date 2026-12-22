import { describe, expect, it } from "vitest";
import {
  authorityOf,
  fillTemplate,
  isHostName,
  isLoopbackName,
  parseEntry,
  parseHostEntry,
} from "../../config/index.ts";

describe("parseEntry", () => {
  it.each([
    ["API.example.com:8443", { host: "api.example.com", port: 8443 }],
    [" Example.com. ", { host: "example.com", port: undefined }],
  ])("reads %j", (entry, expected) => {
    expect(parseEntry(entry)).toEqual(expected);
  });
});

describe("authorityOf", () => {
  it("omits the TLS port and keeps any other", () => {
    expect(authorityOf("api.example.com", 443)).toBe("api.example.com");
    expect(authorityOf("api.example.com", 8443)).toBe("api.example.com:8443");
  });
});

describe("isLoopbackName", () => {
  it.each([
    ["localhost", true],
    ["db.localhost", true],
    ["notlocalhost", false],
    ["localhost.example.com", false],
  ])("%s is %s", (host, expected) => {
    expect(isLoopbackName(host)).toBe(expected);
  });
});

describe("fillTemplate", () => {
  it("puts the secret at every marker", () => {
    expect(fillTemplate("Bearer {secret}", "s3")).toBe("Bearer s3");
    expect(fillTemplate("{secret}:{secret}", "s3")).toBe("s3:s3");
  });

  it("puts a secret with $ replacement patterns in as written", () => {
    const secret = "ab$&cd$$ef$`gh$'ij";

    expect(fillTemplate("Bearer {secret}", secret)).toBe(`Bearer ${secret}`);
  });
});

describe("isHostName", () => {
  it.each([
    ["api.example.com", true],
    ["a_b.example.com", true],
    ["10.0.0.5", true],
    ["API.example.com", false],
    ["-a.example.com", false],
    ["a-.example.com", false],
    ["a..example.com", false],
    ["", false],
    [`${"a".repeat(64)}.com`, false],
    [`${"a.".repeat(127)}b`, false],
  ])("%j is %s", (host, expected) => {
    expect(isHostName(host)).toBe(expected);
  });
});

describe("parseHostEntry", () => {
  it.each([
    ["Docs.Example.test", true, { host: "docs.example.test", port: undefined }],
    ["git.example.test:8443", true, { host: "git.example.test", port: 8443 }],
    ["*.corp.test", true, { problem: "must be a host name or host:port" }],
    ["*.corp.test", false, { problem: "must be a host name" }],
    ["gw.corp.test:443", false, { problem: "must be a host name" }],
    ["a.test:80", true, { problem: "names port 80, and plain HTTP is never forwarded" }],
    ["a.test:0", true, { problem: "has a port that is not a number from 1 to 65535" }],
    ["a.test:65536", true, { problem: "has a port that is not a number from 1 to 65535" }],
    ["10.0.0.5", true, { problem: "must not be an IP address" }],
    ["[::1]", true, { problem: "must not be an IP address" }],
    ["db.localhost", false, { problem: "must not name loopback" }],
  ])("reads %j with a port allowed: %s as %j", (text, withPort, expected) => {
    expect(parseHostEntry(text, withPort)).toEqual(expected);
  });
});
