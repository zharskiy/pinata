import { isIP } from "node:net";
import { replaceLiteral } from "../../shared/helpers/index.ts";

export const TLS_PORT = 443;

export const HTTP_PORT = 80;

export const MAX_PORT = 65_535;

const MAX_NAME_LENGTH = 253;

const LABEL = /^[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?$/;

const NUMERIC_LABEL = /^(0x[0-9a-f]*|[0-9]+)$/;

const WRITTEN_PORT = /^(.*):([0-9]+)$/;

const DECIMAL_PORT = /^[1-9][0-9]{0,4}$/;

export const SECRET_MARKER = "{secret}";

export const normalizeHost = (host: string) => host.trim().toLowerCase().replace(/\.$/, "");

export const parseEntry = (entry: string) => {
  const withPort = WRITTEN_PORT.exec(entry.trim());

  return withPort === null
    ? { host: normalizeHost(entry), port: undefined }
    : { host: normalizeHost(withPort[1] ?? ""), port: Number(withPort[2]) };
};

export const authorityOf = (host: string, port: number) => (port === TLS_PORT ? host : `${host}:${port}`);

export const isLoopbackName = (host: string) => host === "localhost" || host.endsWith(".localhost");

export const isHostName = (host: string) =>
  host.length <= MAX_NAME_LENGTH && host.split(".").every((label) => LABEL.test(label));

export const isNumericName = (host: string) => NUMERIC_LABEL.test(host.split(".").at(-1) ?? "");

export type HostEntry = { host: string; port: number | undefined } | { problem: string };

const portProblem = (text: string) => {
  if (!DECIMAL_PORT.test(text) || Number(text) > MAX_PORT) {
    return `has a port that is not a number from 1 to ${MAX_PORT}`;
  }

  return Number(text) === HTTP_PORT ? "names port 80, and plain HTTP is never forwarded" : undefined;
};

const nameProblem = (name: string, withPort: boolean) => {
  if (!isHostName(name)) {
    return withPort ? "must be a host name or host:port" : "must be a host name";
  }

  if (isNumericName(name)) {
    return "must not be an IP address";
  }

  return isLoopbackName(name) ? "must not name loopback" : undefined;
};

export const parseHostEntry = (text: string, withPort: boolean): HostEntry => {
  const lower = text.toLowerCase();

  if (isIP(lower.replace(/^\[|\]$/g, "")) !== 0) {
    return { problem: "must not be an IP address" };
  }

  const written = withPort ? WRITTEN_PORT.exec(lower) : null;
  const host = written === null ? lower : (written[1] ?? "");
  const problem =
    (written === null ? undefined : portProblem(written[2] ?? "")) ?? nameProblem(host, withPort);

  if (problem !== undefined) {
    return { problem };
  }

  return { host, port: written === null ? undefined : Number(written[2]) };
};

export const fillTemplate = (template: string, secret: string) =>
  replaceLiteral(template, SECRET_MARKER, secret);
