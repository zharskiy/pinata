import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

const AI_PACKAGE = join("@earendil-works", "pi-ai");

const PROVIDERS_EXPORT = "./providers/*";

const PLAIN_HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

const installRoot = (dir) => {
  const parent = dirname(dir);

  if (parent === dir) {
    return undefined;
  }

  return basename(dir) === "node_modules" ? parent : installRoot(parent);
};

const declaresWorkspaces = (dir) => {
  try {
    return JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).workspaces !== undefined;
  } catch {
    return false;
  }
};

const workspaceRoot = (dir) => {
  if (declaresWorkspaces(dir)) {
    return dir;
  }

  const parent = dirname(dir);

  return parent === dir ? undefined : workspaceRoot(parent);
};

const packageDirFrom = (start, stop) => {
  const candidate = join(start, "node_modules", AI_PACKAGE);

  if (existsSync(join(candidate, "package.json"))) {
    return candidate;
  }

  const parent = dirname(start);

  return start === stop || parent === start ? undefined : packageDirFrom(parent, stop);
};

const providersTarget = (aiDir) => {
  const manifest = JSON.parse(readFileSync(join(aiDir, "package.json"), "utf8"));
  const target = manifest.exports?.[PROVIDERS_EXPORT]?.import;

  if (typeof target !== "string") {
    throw new Error(`${aiDir}: no ${PROVIDERS_EXPORT} export`);
  }

  return join(aiDir, target.replace("*", "all"));
};

const keyVariables = async (apiKey, found = []) => {
  const asked = [];
  const ctx = {
    env: async (name) => {
      asked.push(name);

      return found.includes(name) ? undefined : `<${name}>`;
    },
    fileExists: async () => false,
  };
  const result = await apiKey.resolve({ ctx, signal: new AbortController().signal });
  const sent = JSON.stringify([result?.auth.apiKey, result?.auth.headers]);
  const used = asked.filter((name) => sent.includes(`<${name}>`));

  return used.length === 0 ? found : keyVariables(apiKey, [...found, ...used]);
};

const entryOf = async (providers, builtin, id) => {
  const hosts = hostsOf(providers, id);
  const apiKey = builtin.find((provider) => provider.id === id)?.auth.apiKey;
  const envVars = apiKey === undefined ? [] : await keyVariables(apiKey).catch(() => []);

  return envVars.length > 0 ? { hosts, envVars } : { hosts };
};

const hostOf = (baseUrl) => {
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();

    return PLAIN_HOST.test(host) ? host : "";
  } catch {
    return "";
  }
};

const hostsOf = (providers, id) => {
  const hosts = providers
    .getAllBuiltinModels(id)
    .map((model) => hostOf(model.baseUrl))
    .filter((host) => host !== "");

  return [...new Set(hosts)].sort();
};

const main = async (piPackageDir) => {
  const aiDir = packageDirFrom(
    piPackageDir,
    installRoot(piPackageDir) ?? workspaceRoot(piPackageDir) ?? piPackageDir,
  );

  if (aiDir === undefined) {
    throw new Error(`${piPackageDir}: ${AI_PACKAGE} not found`);
  }

  const providers = await import(pathToFileURL(providersTarget(aiDir)).href);
  const ids = [...providers.getBuiltinProviders()].sort();
  const builtin = providers.builtinProviders();
  const entries = await Promise.all(ids.map(async (id) => [id, await entryOf(providers, builtin, id)]));

  process.stdout.write(`${JSON.stringify(Object.fromEntries(entries))}\n`);
};

main(process.argv[2] ?? process.cwd()).catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);

  process.exitCode = 1;
});
