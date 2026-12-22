import type { CredentialRule } from "../config/index.ts";
import { placeholderFor } from "../shared/index.ts";
import type { Endpoint } from "./endpoints.ts";

export type RuleBody = Omit<CredentialRule, "id" | "host" | "port">;

export interface Section<T> {
  value: T;
  rules: CredentialRule[];
  notices: string[];
}

export interface DeriveContext {
  salt: string;
  agentDir: string;
}

const DERIVED_PREFIX = "derived:";

export const placeholderOf = (context: { salt: string }, identity: string, apiKey?: unknown) =>
  placeholderFor(context.salt, identity, apiKey);

export const noticeOnly = <T>(value: T, ...notices: string[]): Section<T> => ({ value, rules: [], notices });

export const rulesFor = (
  identity: string,
  endpoints: Endpoint[],
  { pathPrefix, ...body }: RuleBody,
): CredentialRule[] =>
  endpoints.map((endpoint) => ({
    id: `${DERIVED_PREFIX}${identity}`,
    host: endpoint.host,
    ...(endpoint.port === undefined ? {} : { port: endpoint.port }),
    ...body,
    ...(pathPrefix === undefined ? {} : { pathPrefix }),
  }));

export const mergeSections = <T>(sections: Array<Section<T>>) => ({
  values: sections.map((section) => section.value),
  rules: sections.flatMap((section) => section.rules),
  notices: sections.flatMap((section) => section.notices),
});
