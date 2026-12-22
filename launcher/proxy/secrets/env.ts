import { type CredentialRule, parentProxyOf } from "../../config/index.ts";
import { LauncherError } from "../../shared/index.ts";
import type { CachedSecret } from "./cache.ts";
import { unavailable } from "./errors.ts";

interface EnvSecretEntry {
  key: string;
  name: string;
}

const LINE_BREAK = /[\r\n]/;

export const envSecret = (key: string, envSecrets: ReadonlyMap<string, string>): CachedSecret => {
  const value = envSecrets.get(key);

  if (value === undefined || value === "") {
    throw unavailable(`env secret for ${key} was not handed to the proxy by pinata`);
  }

  if (LINE_BREAK.test(value)) {
    throw unavailable(`env secret for ${key} holds a line break; remove it from the variable`);
  }

  return { value };
};

const envSecretEntries = (rules: CredentialRule[]): EnvSecretEntry[] =>
  rules.flatMap((rule) => ("env" in rule.secret ? [{ key: rule.id, name: rule.secret.env }] : []));

export const parentProxyAuth = (env: NodeJS.ProcessEnv) => {
  const target = parentProxyOf(env);

  return target === undefined || "unsupported" in target ? undefined : target.credentials;
};

const assertSingleLine = (entries: EnvSecretEntry[], env: NodeJS.ProcessEnv) => {
  const broken = entries.map((entry) => entry.name).find((name) => LINE_BREAK.test(env[name] ?? ""));

  if (broken !== undefined) {
    throw new LauncherError(`${broken} contains a line break and cannot be used as a credential`);
  }
};

const envValues = (entries: EnvSecretEntry[], env: NodeJS.ProcessEnv) =>
  Object.fromEntries(
    entries.flatMap((entry) => {
      const value = env[entry.name];

      return value === undefined || value === "" ? [] : [[entry.key, value] as const];
    }),
  );

export const envSecretsFor = (rules: CredentialRule[], env: NodeJS.ProcessEnv): Record<string, string> => {
  const entries = envSecretEntries(rules);

  assertSingleLine(entries, env);

  return envValues(entries, env);
};
