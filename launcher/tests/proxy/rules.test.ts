import { describe, expect, it } from "vitest";
import type { CredentialRule } from "../../config/index.ts";
import {
  matchRules,
  rewriteRequestHeaders,
  ruleApplies,
  scrubResponseHeaders,
  withoutStrayPlaceholders,
} from "../../proxy/rules.ts";

const PLACEHOLDER = "pinata-0123456789abcdef01234567";

const DOLLARS = "ab$&cd$$ef$`gh$'ij";

const rule = (overrides: Partial<Pick<CredentialRule, "id" | "host" | "port">> = {}): CredentialRule => ({
  id: "api",
  host: "api.test",
  placeholder: PLACEHOLDER,
  secret: { env: "API" },
  ...overrides,
});

const headerRule = (header: string, template = "{secret}"): CredentialRule => ({
  ...rule(),
  header,
  template,
});

describe("matchRules", () => {
  const rules = [
    rule({ id: "root" }),
    rule({ id: "alt", port: 8443 }),
    rule({ id: "other", host: "other.test" }),
  ];

  it("matches the host in any case, on the default port", () => {
    expect(matchRules(rules, "API.test", 443).map((entry) => entry.id)).toEqual(["root"]);
  });

  it("matches a rule port only on that port", () => {
    expect(matchRules(rules, "api.test", 8443).map((entry) => entry.id)).toEqual(["alt"]);
  });
});

describe("rewriteRequestHeaders", () => {
  it("substitutes the placeholder in auth-like headers and strips it from any other header", () => {
    const headers = [
      ["Authorization", `Bearer ${PLACEHOLDER}`],
      ["x-api-key", PLACEHOLDER],
      ["proxy-authorization", PLACEHOLDER],
      ["Sec-WebSocket-Key", PLACEHOLDER],
      ["x-trace", PLACEHOLDER],
      ["accept", "*/*"],
    ] as const;

    expect(rewriteRequestHeaders([...headers], rule(), "secret").headers).toEqual([
      ["Authorization", "Bearer secret"],
      ["x-api-key", "secret"],
      ["accept", "*/*"],
    ]);
  });

  it("sends a secret with $ replacement patterns byte-exact", () => {
    expect(rewriteRequestHeaders([["x-api-key", `k=${PLACEHOLDER}`]], rule(), DOLLARS).headers).toEqual([
      ["x-api-key", `k=${DOLLARS}`],
    ]);
  });

  it("substitutes only in the header a header rule names", () => {
    const header = headerRule("x-api-key");
    const headers = [
      ["x-api-key", PLACEHOLDER],
      ["Authorization", `Bearer ${PLACEHOLDER}`],
      ["x-echo-token", PLACEHOLDER],
    ] as const;

    expect(rewriteRequestHeaders([...headers], header, "secret").headers).toEqual([["x-api-key", "secret"]]);
  });

  it("strips a stray placeholder when the secret is unavailable", () => {
    const header = headerRule("x-api-key");

    expect(rewriteRequestHeaders([["sec-websocket-key", PLACEHOLDER]], header, undefined).headers).toEqual(
      [],
    );
  });

  it("sets the header from the template when it is absent", () => {
    const git = headerRule("authorization", "Basic {secret}");

    expect(rewriteRequestHeaders([["accept", "*/*"]], git, "c2VjcmV0").headers).toEqual([
      ["accept", "*/*"],
      ["authorization", "Basic c2VjcmV0"],
    ]);
  });

  it("sets the template when the rule header still carries the placeholder", () => {
    const header = headerRule("x-goog-user-project");

    expect(rewriteRequestHeaders([["x-goog-user-project", PLACEHOLDER]], header, "secret").headers).toEqual([
      ["x-goog-user-project", "secret"],
    ]);
  });

  it("leaves a header the client set to its own value", () => {
    const header = headerRule("x-api-key");

    expect(rewriteRequestHeaders([["x-api-key", "mine"]], header, "secret").headers).toEqual([
      ["x-api-key", "mine"],
    ]);
  });

  it("strips the placeholder header when the secret is unavailable", () => {
    const headers = [
      ["authorization", `Bearer ${PLACEHOLDER}`],
      ["accept", "*/*"],
    ] as const;

    expect(rewriteRequestHeaders([...headers], headerRule("authorization"), undefined).headers).toEqual([
      ["accept", "*/*"],
    ]);
  });
});

describe("scrubResponseHeaders", () => {
  it("replaces the secret by its placeholder in every header value", () => {
    const scrubbed = scrubResponseHeaders(
      [
        ["Location", "https://api.test/cb?code=1&token=secret-value"],
        ["Set-Cookie", "session=secret-value; Secure"],
        ["WWW-Authenticate", 'Bearer realm="secret-value"'],
        ["x-other", "plain"],
      ],
      [{ value: "secret-value", placeholder: PLACEHOLDER }],
    );

    expect(scrubbed).toEqual([
      ["Location", `https://api.test/cb?code=1&token=${PLACEHOLDER}`],
      ["Set-Cookie", `session=${PLACEHOLDER}; Secure`],
      ["WWW-Authenticate", `Bearer realm="${PLACEHOLDER}"`],
      ["x-other", "plain"],
    ]);
  });

  it("puts a placeholder with $ replacement patterns back as written, never the secret", () => {
    expect(
      scrubResponseHeaders([["x-echo", "a-secret-z"]], [{ value: "secret", placeholder: DOLLARS }]),
    ).toEqual([["x-echo", `a-${DOLLARS}-z`]]);
  });
});

describe("Basic credentials", () => {
  const b64 = (text: string) => Buffer.from(text).toString("base64");

  it("substitutes the placeholder inside a Basic value and re-encodes it", () => {
    const sent = b64(`x-access-token:${PLACEHOLDER}`);
    const rewritten = rewriteRequestHeaders([["Authorization", `Basic ${sent}`]], rule(), "gho_real");

    expect(rewritten.headers).toEqual([["Authorization", `Basic ${b64("x-access-token:gho_real")}`]]);
    expect(rewritten.secrets).toEqual([{ value: b64("x-access-token:gho_real"), placeholder: sent }]);
  });

  it("re-encodes a secret with $ replacement patterns byte-exact", () => {
    const sent = b64(`me:${PLACEHOLDER}`);
    const rewritten = rewriteRequestHeaders([["authorization", `Basic ${sent}`]], rule(), DOLLARS);

    expect(rewritten.headers).toEqual([["authorization", `Basic ${b64(`me:${DOLLARS}`)}`]]);
  });

  it("decides and strips on the decoded view", () => {
    const encoded = `Basic ${b64(`me:${PLACEHOLDER}`)}`;
    const headers: Array<readonly [string, string]> = [
      ["authorization", encoded],
      ["x-trace", encoded],
      ["accept", "*/*"],
    ];

    expect(ruleApplies(headers, rule())).toBe(true);
    expect(withoutStrayPlaceholders(headers, rule())).toEqual([
      ["authorization", encoded],
      ["accept", "*/*"],
    ]);
    expect(ruleApplies([["authorization", `Basic ${b64("me:other")}`]], rule())).toBe(false);
    expect(rewriteRequestHeaders([["authorization", encoded]], rule(), undefined).headers).toEqual([]);
  });

  it("scrubs the exact base64 it sent from response headers", () => {
    const sent = b64(`me:${PLACEHOLDER}`);
    const rewritten = rewriteRequestHeaders([["authorization", `Basic ${sent}`]], rule(), "s3cret");
    const echoed = b64("me:s3cret");
    const scrubbed = scrubResponseHeaders(
      [
        ["x-echo", `Basic ${echoed}`],
        ["x-raw", "s3cret"],
      ],
      [{ value: "s3cret", placeholder: PLACEHOLDER }, ...rewritten.secrets],
    );

    expect(JSON.stringify(scrubbed)).not.toContain(echoed);
    expect(scrubbed).toEqual([
      ["x-echo", `Basic ${sent}`],
      ["x-raw", PLACEHOLDER],
    ]);
  });
});
