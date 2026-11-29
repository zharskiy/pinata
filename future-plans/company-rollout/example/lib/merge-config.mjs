import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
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

const childOf = (value, key) => (isObject(value) ? value[key] : undefined);

const ownedBy = (record, user, company) => {
  if (isObject(company)) {
    const entries = Object.keys(company)
      .filter((key) => !OWNED_WHOLE.includes(key))
      .map((key) => [key, ownedBy(childOf(record, key), childOf(user, key), company[key])])
      .filter(([, value]) => !isEmpty(value));

    return Object.fromEntries(entries);
  }

  if (Array.isArray(company)) {
    const had = Array.isArray(user) ? user.map(identity) : [];
    const mine = Array.isArray(record) ? record.map(identity) : [];

    return company.filter((item) => identity(item).startsWith("id:") || mine.includes(identity(item)) || !had.includes(identity(item)));
  }

  return company;
};

const staleIn = (record, owned) => {
  if (isObject(record)) {
    const entries = Object.keys(record)
      .map((key) => [key, isObject(owned) && Object.hasOwn(owned, key) ? staleIn(record[key], owned[key]) : record[key]])
      .filter(([, value]) => value !== undefined && !isEmpty(value));

    return Object.fromEntries(entries);
  }

  if (Array.isArray(record)) {
    const kept = Array.isArray(owned) ? owned.map(identity) : [];

    return record.filter((item) => !kept.includes(identity(item)));
  }

  return owned === undefined ? record : undefined;
};

const sameJson = (left, right) => JSON.stringify(left) === JSON.stringify(right);

const removeOwned = (user, owned) => {
  if (isObject(user) && isObject(owned)) {
    return Object.keys(owned).reduce((kept, key) => {
      const { [key]: current, ...rest } = kept;

      if (current === undefined || OWNED_WHOLE.includes(key)) {
        return rest;
      }

      const remaining = removeOwned(current, owned[key]);

      return remaining === undefined || isEmpty(remaining) ? rest : { ...rest, [key]: remaining };
    }, user);
  }

  if (Array.isArray(user) && Array.isArray(owned)) {
    return user.filter((item) => !owned.some((mine) => sameJson(mine, item)));
  }

  return sameJson(user, owned) ? undefined : user;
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

const pinataAccepts = (pinata, draft, target) => {
  const result = spawnSync(pinata, ["config"], {
    cwd: homedir(),
    encoding: "utf8",
    env: { ...process.env, PINATA_USER_CONFIG: draft },
    stdio: ["ignore", "ignore", "pipe"],
  });

  if (result.status !== 0) {
    throw new Error(`the installed pinata rejects the merged config, so ${target} is unchanged:\n${(result.stderr ?? String(result.error)).replaceAll(draft, target)}`);
  }
};

const writeAtomically = (path, value, pinata) => {
  const target = existsSync(path) ? realpathSync(path) : path;

  mkdirSync(dirname(target), { recursive: true, mode: 0o700 });

  const mode = existsSync(target) ? statSync(target).mode & 0o777 : 0o600;
  const draft = `${target}.${process.pid}.tmp`;

  writeFileSync(draft, `${JSON.stringify(value, null, 2)}\n`, { mode });

  chmodSync(draft, mode);

  try {
    if (pinata !== undefined) {
      pinataAccepts(pinata, draft, target);
    }
  } catch (error) {
    rmSync(draft, { force: true });

    throw error;
  }

  renameSync(draft, target);
};

const writeChanged = (path, before, after, pinata) => {
  if (existsSync(path) && sameJson(before, after)) {
    return;
  }

  writeAtomically(path, after, pinata);
};

const apply = ([configPath, fragmentPath, schemaPath, repo, node, pinata]) => {
  const { update, ...shared } = fragmentFor(fragmentPath, repo, node);
  const before = readJson(configPath, {});
  const { update: _previous, ...config } = before;
  const company = knowsUpdate(schemaPath) && update !== undefined ? { ...shared, update } : shared;
  const record = readJson(recordPath(repo), {});
  const owned = ownedBy(record, config, shared);
  const kept = removeOwned(config, staleIn(record, owned)) ?? {};

  writeChanged(configPath, before, mergeValue(kept, company), pinata);

  writeChanged(recordPath(repo), record, owned);
};

const remove = ([configPath, repo]) => {
  if (existsSync(configPath)) {
    const before = readJson(configPath, {});

    writeChanged(configPath, before, removeOwned(before, { ...readJson(recordPath(repo), {}), update: null }) ?? {});
  }

  writeAtomically(recordPath(repo), {});
};

const defaults = ([settingsPath, fragmentPath]) => {
  const before = readJson(settingsPath, {});

  writeChanged(settingsPath, before, withDefaults(before, readJson(fragmentPath, {})));
};

const actions = { apply, remove, defaults };

const [action, ...args] = process.argv.slice(2);

if (actions[action] === undefined) {
  process.stderr.write(
    "usage: merge-config.mjs apply <config> <fragment> <schema> <repo> <node> [<pinata>] | remove <config> <repo> | defaults <settings> <fragment>\n",
  );

  process.exit(2);
}

try {
  actions[action](args);
} catch (error) {
  process.stderr.write(`merge-config: ${error.message}\n`);

  process.exit(1);
}
