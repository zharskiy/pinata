import { isPlainObject } from "../../shared/helpers/index.ts";
import { isSecretShapedValue } from "../shared/index.ts";
import { hasQueryCredential } from "./endpoints.ts";
import { deriveHeaders, type HeaderTarget } from "./headers.ts";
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
  "field",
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

const PLAIN_FIELDS = new Set(["name", "description", "toolExposure"]);

export const isSecretValue = (value: string) => isSecretShapedValue(value) || hasQueryCredential(value);

const isSecretField = (name: string, value: string) =>
  !isInertValue(value) && (isSecretFieldName(name) || isSecretValue(value));

export const placeholderNotice = (label: string, field: string) =>
  `${label}: ${field} is a placeholder in the sandbox; add credentials.rules for the host it calls`;

const HEADER_IDENTITY_STEPS: Record<string, string> = { modelOverrides: "override" };

const maskField = (
  context: DeriveContext,
  target: HeaderTarget,
  path: string[],
  name: string,
  value: unknown,
): Section<unknown> => {
  if (PLAIN_FIELDS.has(name)) {
    return noticeOnly(value);
  }

  if (name === "headers") {
    const parents = path.slice(0, -1).map((step) => HEADER_IDENTITY_STEPS[step] ?? step);
    const identity = [target.identity, ...parents].join(":");

    return deriveHeaders(context, { ...target, identity, pointer: [...target.pointer, ...path] }, value);
  }

  if (typeof value === "string" && isSecretField(name, value)) {
    return noticeOnly(
      placeholderOf(context, `${target.identity}:field:${path.join(":")}`),
      placeholderNotice(target.label, path.join(".")),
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
