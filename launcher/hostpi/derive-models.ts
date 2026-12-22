import { join } from "node:path";
import { isPlainObject } from "../../shared/helpers/index.ts";
import { type Endpoint, endpointOf, hasQueryCredential, httpsEndpoint, strippedUrl } from "./endpoints.ts";
import { objectOr } from "./json.ts";
import { noHostNotice, providerEndpoints } from "./provider-endpoints.ts";
import { type DeriveContext, mergeSections, placeholderOf, rulesFor, type Section } from "./rules.ts";
import { maskFields } from "./secret-fields.ts";
import type { JsonObject, ProviderHosts } from "./types.ts";

interface ProviderScope {
  context: DeriveContext;
  id: string;
  file: string;
  endpoints: Endpoint[];
}

const modelEndpoints = (scope: ProviderScope, model: JsonObject) =>
  model.baseUrl === undefined ? scope.endpoints : httpsEndpoint(model.baseUrl);

const queryCredential = (label: string, key: string, what: string) => ({
  value: [],
  rules: [],
  notices: [
    `${label}: ${key} carries a credential in its query string; ${what} stays out of the sandbox, use a header instead`,
  ],
});

const modelSection = (scope: ProviderScope, model: unknown, index: number): Section<unknown[]> => {
  if (!isPlainObject(model)) {
    return { value: [model], rules: [], notices: [] };
  }

  const key = `providers.${scope.id}.models[${index}].baseUrl`;

  if (hasQueryCredential(model.baseUrl)) {
    return queryCredential(`models ${scope.id}`, key, "the model");
  }

  const ownId = typeof model.id === "string" ? model.id : undefined;
  const modelId = ownId ?? String(index);
  const stripped = strippedUrl(`models ${scope.id}`, key, model.baseUrl);
  const { baseUrl, ...fields } = model;
  const masked = maskFields(
    scope.context,
    {
      label: `models ${scope.id}`,
      identity: `models:${scope.id}:model:${modelId}`,
      file: scope.file,
      pointer: ["providers", scope.id, "models", ownId === undefined ? index : `[id=${ownId}]`],
      endpoints: modelEndpoints(scope, model),
    },
    fields,
  );
  const value = baseUrl === undefined ? masked.value : { ...masked.value, baseUrl: stripped.value };

  return {
    value: [value],
    rules: masked.rules,
    notices: [...stripped.notices, ...masked.notices],
  };
};

const localNotices = (id: string, provider: JsonObject) => {
  const models = Array.isArray(provider.models) ? provider.models.filter(isPlainObject) : [];
  const local = [provider.baseUrl, ...models.map((model) => model.baseUrl)]
    .filter((url) => url !== undefined)
    .map(endpointOf)
    .flatMap((result) => ("local" in result ? [result.local] : []));

  return [...new Set(local)].map(
    (host) => `models ${id}: ${host} is a host-local or plain-http endpoint, not reachable from the sandbox`,
  );
};

const apiKeySection = (scope: ProviderScope, provider: JsonObject): Section<JsonObject> => {
  if (typeof provider.apiKey !== "string") {
    return { value: {}, rules: [], notices: [] };
  }

  const identity = `models:${scope.id}:apiKey`;
  const placeholder = placeholderOf(scope.context, identity, provider.apiKey);

  return {
    value: { apiKey: placeholder },
    rules: rulesFor(identity, scope.endpoints, { placeholder, secret: { piAuth: scope.id } }),
    notices: [],
  };
};

const needsHost = (provider: JsonObject) =>
  typeof provider.apiKey === "string" || provider.headers !== undefined;

const providerSection = (scope: ProviderScope, provider: JsonObject): Section<Array<[string, unknown]>> => {
  const key = `providers.${scope.id}.baseUrl`;

  if (hasQueryCredential(provider.baseUrl)) {
    return queryCredential(`models ${scope.id}`, key, "the provider");
  }

  const keyed = apiKeySection(scope, provider);
  const { apiKey: _apiKey, baseUrl, models: listed, ...fields } = provider;
  const masked = maskFields(
    scope.context,
    {
      label: `models ${scope.id}`,
      identity: `models:${scope.id}`,
      file: scope.file,
      pointer: ["providers", scope.id],
      endpoints: scope.endpoints,
    },
    fields,
  );
  const models = Array.isArray(listed)
    ? mergeSections(listed.map((model, index) => modelSection(scope, model, index)))
    : undefined;
  const stripped = strippedUrl(`models ${scope.id}`, key, provider.baseUrl);
  const rendered = {
    ...masked.value,
    ...keyed.value,
    ...(baseUrl === undefined ? {} : { baseUrl: stripped.value }),
    ...(models === undefined ? {} : { models: models.values.flat() }),
  };
  const hostless =
    scope.endpoints.length === 0 && needsHost(provider) ? [noHostNotice(`models ${scope.id}`)] : [];

  return {
    value: [[scope.id, rendered]],
    rules: [...keyed.rules, ...masked.rules, ...(models?.rules ?? [])],
    notices: [
      ...stripped.notices,
      ...localNotices(scope.id, provider),
      ...hostless,
      ...masked.notices,
      ...(models?.notices ?? []),
    ],
  };
};

export const deriveModels = (
  context: DeriveContext,
  models: JsonObject,
  providerHosts: ProviderHosts,
): Section<JsonObject> => {
  const providers = objectOr(models.providers);
  const file = join(context.agentDir, "models.json");
  const merged = mergeSections(
    Object.entries(providers).map(([id, provider]): Section<Array<[string, unknown]>> => {
      if (!isPlainObject(provider)) {
        return { value: [[id, provider]], rules: [], notices: [] };
      }

      const endpoints = providerEndpoints(id, providers, providerHosts);

      return providerSection({ context, id, file, endpoints }, provider);
    }),
  );

  const { providers: _providers, ...fields } = models;
  const masked = maskFields(
    context,
    { label: "models.json", identity: "models.json", file, pointer: [], endpoints: [] },
    fields,
  );

  return {
    value: { ...masked.value, providers: Object.fromEntries(merged.values.flat()) },
    rules: merged.rules,
    notices: [...masked.notices, ...merged.notices],
  };
};
