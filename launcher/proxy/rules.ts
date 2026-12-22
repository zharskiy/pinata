import { replaceLiteral } from "../../shared/helpers/index.ts";
import { type CredentialRule, fillTemplate, normalizeHost, TLS_PORT } from "../config/index.ts";
import { isAuthLikeHeader } from "../shared/index.ts";

export type HeaderPair = readonly [string, string];

export interface ScrubSecret {
  value: string;
  placeholder: string;
}

const FETCH_RESERVED = "sec-";

export const rulesOfHost = (rules: CredentialRule[], host: string) =>
  rules.filter((rule) => normalizeHost(rule.host) === normalizeHost(host));

export const matchRules = (rules: CredentialRule[], host: string, port: number) =>
  rulesOfHost(rules, host).filter((rule) => (rule.port ?? TLS_PORT) === port);

const BASIC = /^Basic\s+([A-Za-z0-9+/=]+)$/i;

const decodedBasic = (encoded: string) => Buffer.from(encoded, "base64").toString("latin1");

const basicText = (value: string) => {
  const encoded = BASIC.exec(value)?.[1];

  return encoded === undefined ? undefined : decodedBasic(encoded);
};

const viewOf = (value: string) => basicText(value) ?? value;

const carries = (value: string, placeholder: string) =>
  placeholder !== "" && viewOf(value).includes(placeholder);

export const withoutOtherPlaceholders = (
  headers: HeaderPair[],
  rules: CredentialRule[],
  matching: CredentialRule[],
) => {
  const kept = new Set(matching.map((rule) => rule.placeholder));
  const others = rules.map((rule) => rule.placeholder).filter((placeholder) => !kept.has(placeholder));

  return headers.filter(([, value]) => !others.some((placeholder) => carries(value, placeholder)));
};

const isRuleHeader = (name: string, rule: CredentialRule) =>
  rule.header !== undefined && name.toLowerCase() === rule.header.toLowerCase();

const isCarrier = (name: string, rule: CredentialRule) =>
  rule.header === undefined
    ? isAuthLikeHeader(name) && !name.toLowerCase().startsWith(FETCH_RESERVED)
    : isRuleHeader(name, rule);

export const withoutStrayPlaceholders = (headers: HeaderPair[], rule: CredentialRule) =>
  headers.filter(([name, value]) => isCarrier(name, rule) || !carries(value, rule.placeholder));

export const ruleApplies = (headers: HeaderPair[], rule: CredentialRule) => {
  const placeholderSent = headers.some(
    ([name, value]) => isCarrier(name, rule) && carries(value, rule.placeholder),
  );
  const headerMissing = rule.header !== undefined && !headers.some(([name]) => isRuleHeader(name, rule));

  return placeholderSent || headerMissing;
};

export interface RewrittenHeaders {
  headers: HeaderPair[];
  secrets: ScrubSecret[];
}

interface Substituted {
  pair: HeaderPair;
  sent?: ScrubSecret;
}

const latin1 = (text: string) => Buffer.from(text, "utf8").toString("latin1");

const substituteOne = (pair: HeaderPair, rule: CredentialRule, secret: string): Substituted => {
  const [name, value] = pair;
  const { placeholder } = rule;

  if (!isCarrier(name, rule) || !carries(value, placeholder)) {
    return { pair };
  }

  const original = BASIC.exec(value)?.[1];

  if (original === undefined) {
    return { pair: [name, replaceLiteral(value, placeholder, secret)] };
  }

  const filled = replaceLiteral(decodedBasic(original), placeholder, latin1(secret));
  const encoded = Buffer.from(filled, "latin1").toString("base64");

  return { pair: [name, `Basic ${encoded}`], sent: { value: encoded, placeholder: original } };
};

const substitute = (headers: HeaderPair[], rule: CredentialRule, secret: string): RewrittenHeaders => {
  const results = headers.map((pair) => substituteOne(pair, rule, secret));

  return {
    headers: results.map((result) => result.pair),
    secrets: results.flatMap((result) => (result.sent === undefined ? [] : [result.sent])),
  };
};

const setRuleHeader = (headers: HeaderPair[], rule: CredentialRule, secret: string) => {
  if (rule.header === undefined) {
    return headers;
  }

  const present = headers.filter(([name]) => isRuleHeader(name, rule));
  const replace = present.length === 0 || present.some(([, value]) => carries(value, rule.placeholder));

  if (!replace) {
    return headers;
  }

  return [
    ...headers.filter(([name]) => !isRuleHeader(name, rule)),
    [rule.header, fillTemplate(rule.template, secret)] as const,
  ];
};

const strip = (headers: HeaderPair[], rule: CredentialRule) =>
  headers.filter(([name, value]) => !(isCarrier(name, rule) && carries(value, rule.placeholder)));

export const rewriteRequestHeaders = (
  headers: HeaderPair[],
  rule: CredentialRule,
  secret: string | undefined,
): RewrittenHeaders => {
  const kept = withoutStrayPlaceholders(headers, rule);

  if (secret === undefined) {
    return { headers: strip(kept, rule), secrets: [] };
  }

  const substituted = substitute(kept, rule, secret);

  return { headers: setRuleHeader(substituted.headers, rule, secret), secrets: substituted.secrets };
};

const scrubValue = (value: string, secrets: ScrubSecret[]) =>
  secrets
    .filter((secret) => secret.value !== "")
    .reduce((text, secret) => replaceLiteral(text, secret.value, secret.placeholder), value);

export const scrubResponseHeaders = (headers: HeaderPair[], secrets: ScrubSecret[]): HeaderPair[] =>
  headers.map(([name, value]): HeaderPair => [name, scrubValue(value, secrets)]);
