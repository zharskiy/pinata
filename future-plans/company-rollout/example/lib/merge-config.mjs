import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const OWNED_WHOLE = ["update"];

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

const identity = (item) => (isObject(item) && typeof item.id === "string" ? `id:${item.id}` : JSON.stringify(item));

const isEmpty = (value) => (Array.isArray(value) ? value.length === 0 : isObject(value) && Object.keys(value).length === 0);

const readJson = (path, fallback) => (existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : fallback);

const recordPath = (repo) => join(repo, ".state", "merged.json");

const mergeValue = (user, company) => {
  if (isObject(user) && isObject(company)) {
    return Object.keys(company).reduce(
      (merged, key) => ({ ...merged, [key]: OWNED_WHOLE.includes(key) ? company[key] : mergeValue(user[key], company[key]) }),
      user,
    );
  }

  if (Array.isArray(user) && Array.isArray(company)) {
    const ids = company.map(identity);

    return [...user.filter((item) => !ids.includes(identity(item))), ...company];
  }

  return company;
};

const addedItems = (user, company) => {
  if (isObject(company)) {
    const entries = Object.keys(company)
      .filter((key) => !OWNED_WHOLE.includes(key))
      .map((key) => [key, addedItems(isObject(user) ? user[key] : undefined, company[key])])
      .filter(([, value]) => value !== undefined && !isEmpty(value));

    return Object.fromEntries(entries);
  }

  if (Array.isArray(company)) {
    const ids = Array.isArray(user) ? user.map(identity) : [];

    return company.filter((item) => identity(item).startsWith("id:") || !ids.includes(identity(item)));
  }

  return undefined;
};

const removeValue = (user, company, added) => {
  if (isObject(user) && isObject(company)) {
    return Object.keys(company).reduce((kept, key) => {
      const { [key]: current, ...rest } = kept;

      if (current === undefined || OWNED_WHOLE.includes(key)) {
        return rest;
      }

      const remaining = removeValue(current, company[key], isObject(added) ? added[key] : undefined);

      return remaining === undefined || isEmpty(remaining) ? rest : { ...rest, [key]: remaining };
    }, user);
  }

  if (Array.isArray(user) && Array.isArray(company)) {
    const ids = (Array.isArray(added) ? added : []).map(identity);

    return user.filter((item) => !ids.includes(identity(item)));
  }

  return JSON.stringify(user) === JSON.stringify(company) ? undefined : user;
};

const withDefaults = (user, defaults) => {
  if (!isObject(user) || !isObject(defaults)) {
    return user === undefined ? defaults : user;
  }

  return Object.keys(defaults).reduce((merged, key) => ({ ...merged, [key]: withDefaults(user[key], defaults[key]) }), user);
};

const fragmentFor = (path, repo, node) => {
  const text = readFileSync(path, "utf8")
    .replaceAll("{{repo}}", JSON.stringify(repo).slice(1, -1))
    .replaceAll("{{node}}", JSON.stringify(node).slice(1, -1));

  return JSON.parse(text);
};

const knowsUpdate = (schemaPath) => isObject(readJson(schemaPath, {}).properties?.update);

const writeAtomically = (path, value) => {
  const target = existsSync(path) ? realpathSync(path) : path;

  mkdirSync(dirname(target), { recursive: true, mode: 0o700 });

  const mode = existsSync(target) ? statSync(target).mode & 0o777 : 0o600;
  const draft = `${target}.${process.pid}.tmp`;

  writeFileSync(draft, `${JSON.stringify(value, null, 2)}\n`, { mode });

  chmodSync(draft, mode);

  renameSync(draft, target);
};

const writeChanged = (path, before, after) => {
  if (existsSync(path) && JSON.stringify(before) === JSON.stringify(after)) {
    return;
  }

  writeAtomically(path, after);
};

const apply = ([configPath, fragmentPath, schemaPath, repo, node]) => {
  const { update, ...shared } = fragmentFor(fragmentPath, repo, node);
  const before = readJson(configPath, {});
  const { update: _previous, ...config } = before;
  const company = knowsUpdate(schemaPath) && update !== undefined ? { ...shared, update } : shared;
  const record = mergeValue(readJson(recordPath(repo), {}), addedItems(config, shared));

  writeAtomically(recordPath(repo), record);

  writeChanged(configPath, before, mergeValue(config, company));
};

const remove = ([configPath, fragmentPath, repo]) => {
  if (!existsSync(configPath)) {
    return;
  }

  const before = readJson(configPath, {});
  const company = fragmentFor(fragmentPath, repo, "");

  writeChanged(configPath, before, removeValue(before, company, readJson(recordPath(repo), {})) ?? {});
};

const defaults = ([settingsPath, fragmentPath]) => {
  const before = readJson(settingsPath, {});

  writeChanged(settingsPath, before, withDefaults(before, readJson(fragmentPath, {})));
};

const actions = { apply, remove, defaults };

const [action, ...args] = process.argv.slice(2);

if (actions[action] === undefined) {
  process.stderr.write(
    "usage: merge-config.mjs apply <config> <fragment> <schema> <repo> <node> | remove <config> <fragment> <repo> | defaults <settings> <fragment>\n",
  );

  process.exit(2);
}

actions[action](args);
