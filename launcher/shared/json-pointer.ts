import { parseJsonOrUndefined } from "../../shared/helpers/index.ts";
import { strictJson } from "./strict-json.ts";

const SELECTOR = /^\[([^=\]]+)=(.*)\]$/;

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

export const jsonPointerValue = (text: string, key: string) => {
  const value = key
    .split("/")
    .slice(1)
    .map(unescapeToken)
    .reduce<unknown>((current, token) => jsonStep(current, token), parseJsonOrUndefined(strictJson(text)));

  return typeof value === "string" ? value : undefined;
};
