import { parsedUrl, parseJsonOrUndefined } from "../../shared/helpers/index.ts";
import { INI_KEY, iniValue } from "./ini.ts";
import { mavenServerSecret } from "./maven-xml.ts";
import { npmrcValue } from "./npmrc.ts";
import { strictJson } from "./strict-json.ts";

export const TOOL_CONFIG_FORMATS = ["json", "npmrc", "ini", "maven-servers"] as const;

export type ToolConfigFormat = (typeof TOOL_CONFIG_FORMATS)[number];

export const URL_PARTS = ["password", "username"] as const;

export type UrlPart = (typeof URL_PARTS)[number];

interface ToolConfigSelect {
  format?: ToolConfigFormat;
  key: string;
  url?: UrlPart;
}

const JSON_KEY = /^(\/([^~/]|~[01])*)+$/;

const PLAIN_KEY = /^[^\s=]+$/;

const SELECTOR = /^\[([^=\]]+)=(.*)\]$/;

export const urlPartOf = (value: string | undefined, part: UrlPart | undefined) => {
  if (part === undefined) {
    return value;
  }

  const found = parsedUrl(value)?.[part];

  return found === undefined || found === "" ? undefined : decodeURIComponent(found);
};

const unescapeToken = (token: string) => token.replaceAll("~1", "/").replaceAll("~0", "~");

const jsonStep = (value: unknown, token: string) => {
  const selector = SELECTOR.exec(token);

  if (selector !== null) {
    const [, field = "", wanted] = selector;

    return Array.isArray(value)
      ? value.find((item) => typeof item === "object" && item !== null && item[field] === wanted)
      : undefined;
  }

  return typeof value === "object" && value !== null && Object.hasOwn(value, token)
    ? (value as Record<string, unknown>)[token]
    : undefined;
};

const jsonValue = (text: string, key: string) => {
  const value = key
    .split("/")
    .slice(1)
    .map(unescapeToken)
    .reduce<unknown>((current, token) => jsonStep(current, token), parseJsonOrUndefined(strictJson(text)));

  return typeof value === "string" ? value : undefined;
};

const READERS: Record<ToolConfigFormat, (text: string, key: string) => string | undefined> = {
  json: jsonValue,
  npmrc: npmrcValue,
  ini: iniValue,
  "maven-servers": mavenServerSecret,
};

const KEY_PATTERNS: Record<ToolConfigFormat, RegExp> = {
  json: JSON_KEY,
  npmrc: PLAIN_KEY,
  ini: INI_KEY,
  "maven-servers": PLAIN_KEY,
};

export const isToolConfigKey = (format: ToolConfigFormat, key: string) =>
  KEY_PATTERNS[format]?.test(key) ?? false;

export const toolConfigValue = (text: string, select: ToolConfigSelect) =>
  urlPartOf(READERS[select.format ?? "json"](text, select.key), select.url);
