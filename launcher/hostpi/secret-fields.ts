import { isPlainObject } from "../../shared/helpers/index.ts";
import { isSecretShapedValue } from "../shared/index.ts";
import { hasQueryCredential } from "./endpoints.ts";
import { carriesCredential, deriveHeaders, type HeaderTarget } from "./headers.ts";
import { type DeriveContext, mergeSections, noticeOnly, placeholderOf, type Section } from "./rules.ts";
import type { JsonObject } from "./types.ts";

const SECRET_WORDS = [
  "token",
  "tokens",
  "secret",
  "secrets",
  "password",
  "passwd",
  "passphrase",
  "authorization",
  "cookie",
  "credential",
  "credentials",
  "apikey",
  "privatekey",
];

const SHORT_SECRET_SEGMENTS = new Set(["pass", "pat", "jwt", "dsn"]);

const isSecretSegment = (segment: string) =>
  SHORT_SECRET_SEGMENTS.has(segment) || SECRET_WORDS.some((word) => segment.endsWith(word));

const QUALIFIERS = new Set([
  "no",
  "max",
  "min",
  "count",
  "limit",
  "size",
  "length",
  "file",
  "dir",
  "path",
  "mode",
  "url",
  "timeout",
  "ttl",
  "type",
  "name",
  "header",
  "env",
  "var",
]);

const INERT_WORDS = new Set(["", "true", "false", "yes", "no", "on", "off"]);

const segmentsOf = (name: string) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((segment) => segment !== "");

export const isSecretFieldName = (name: string) => {
  const segments = segmentsOf(name);
  const first = segments[0] ?? "";
  const last = segments.at(-1) ?? "";

  if (segments.length === 0 || QUALIFIERS.has(first) || QUALIFIERS.has(last)) {
    return false;
  }

  return segments.some(isSecretSegment) || last.endsWith("key");
};

export const isInertValue = (value: string) =>
  INERT_WORDS.has(value.trim().toLowerCase()) || /^-?\d+(\.\d+)?$/.test(value.trim());

const TEXT_FIELDS = new Set(["name", "description"]);

const BODY_FIELDS = new Set(["samplingParams", "samplingParamsByThinkingLevel", "compat"]);

export const isSecretValue = (value: string) => isSecretShapedValue(value) || hasQueryCredential(value);

const withoutOverride = (path: string[]) => (path[0]?.endsWith("Overrides") ? path.slice(2) : path);

const isBodyField = (path: string[]) => BODY_FIELDS.has(withoutOverride(path)[0] ?? "");

const isSentAsHeaders = (path: string[]) => withoutOverride(path).join() === "headers";

const isSecretField = (path: string[], name: string, value: string) => {
  if (path.at(-2) === "headers") {
    return carriesCredential(name, value);
  }

  return !isInertValue(value) && (isSecretValue(value) || (!isBodyField(path) && isSecretFieldName(name)));
};

export const placeholderNotice = (label: string, field: string) =>
  `${label}: ${field} is a placeholder in the sandbox; add credentials.rules for the host it calls`;

const bodyNotice = (label: string, field: string) =>
  `${label}: ${field} is a placeholder in the sandbox; the proxy fills none in a request body`;

const maskField = (
  context: DeriveContext,
  target: HeaderTarget,
  path: string[],
  name: string,
  value: unknown,
): Section<unknown> => {
  if (name === "toolExposure") {
    return noticeOnly(value);
  }

  if (isSentAsHeaders(path)) {
    return deriveHeaders(
      context,
      {
        ...target,
        identity: [target.identity, ...path.slice(0, -1)].join(":"),
        pointer: [...target.pointer, ...path],
      },
      value,
    );
  }

  if (typeof value === "string") {
    const notice = isBodyField(path) ? bodyNotice : placeholderNotice;

    return TEXT_FIELDS.has(name) || !isSecretField(path, name, value)
      ? noticeOnly(value)
      : noticeOnly(
          placeholderOf(context, `${target.identity}:field:${path.join(":")}`),
          notice(target.label, path.join(".")),
        );
  }

  if (Array.isArray(value)) {
    const { values, ...rest } = mergeSections(
      value.map((item, index) => maskField(context, target, [...path, String(index)], name, item)),
    );

    return { ...rest, value: values };
  }

  return isPlainObject(value) ? maskFields(context, target, value, path) : noticeOnly(value);
};

export const maskFields = (
  context: DeriveContext,
  target: HeaderTarget,
  fields: JsonObject,
  path: string[] = [],
): Section<JsonObject> => {
  const { values, ...rest } = mergeSections(
    Object.entries(fields).map(([name, value]): Section<[string, unknown]> => {
      const section = maskField(context, target, [...path, name], name, value);

      return { ...section, value: [name, section.value] };
    }),
  );

  return { ...rest, value: Object.fromEntries(values) };
};
