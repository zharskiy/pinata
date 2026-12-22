import { hrefWithoutUserinfo, parsedUrl } from "../../shared/helpers/index.ts";
import { TLS_PORT } from "../config/index.ts";
import { hasUrlUserinfo, isSecretName } from "../shared/index.ts";

export interface Endpoint {
  host: string;
  port?: number;
}

export type EndpointResult = { endpoint: Endpoint } | { local: string } | { invalid: true };

const LOOPBACK = /^(localhost|.*\.localhost|127(\.\d+){3}|\[::1\]|::1|0\.0\.0\.0)$/;

export const endpointOf = (url: unknown): EndpointResult => {
  const parsed = parsedUrl(url);

  if (parsed === undefined) {
    return { invalid: true };
  }

  const host = parsed.hostname.toLowerCase();

  if (parsed.protocol !== "https:" || LOOPBACK.test(host)) {
    return { local: host };
  }

  const port = parsed.port === "" ? TLS_PORT : Number(parsed.port);

  return { endpoint: port === TLS_PORT ? { host } : { host, port } };
};

export const httpsEndpoint = (url: unknown): Endpoint[] => {
  const result = endpointOf(url);

  return "endpoint" in result ? [result.endpoint] : [];
};

export const endpointKey = (endpoint: Endpoint) =>
  endpoint.port === undefined ? endpoint.host : `${endpoint.host}:${endpoint.port}`;

export const uniqueEndpoints = (endpoints: Endpoint[]) => [
  ...new Map(endpoints.map((endpoint) => [endpointKey(endpoint), endpoint])).values(),
];

const SECRET_QUERY_NAME = /^(auth|sig|signature|pass|passwd|pwd)$/i;

export const hasQueryCredential = (url: unknown) =>
  [...(parsedUrl(url)?.searchParams.keys() ?? [])].some(
    (name) => isSecretName(name) || SECRET_QUERY_NAME.test(name),
  );

export const hasUrlPassword = (url: unknown) => (parsedUrl(url)?.password ?? "") !== "";

export const withoutUserinfo = (url: unknown) => {
  const parts = parsedUrl(url);

  return parts === undefined ? "" : hrefWithoutUserinfo(parts);
};

export const strippedUrl = (label: string, key: string, url: unknown) =>
  hasUrlUserinfo(url)
    ? {
        value: withoutUserinfo(url),
        notices: [
          `${label}: ${key} carried user credentials; send them in a headers entry, which pinata derives`,
        ],
      }
    : { value: url, notices: [] };
