import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname } from "node:path";

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

const isValueSpec = (value) => isObject(value) && typeof value.type === "string";

const readJson = (path, fallback) => (existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : fallback);

const identity = (item) =>
  isObject(item) && typeof item.id === "string" ? `id:${item.id}` : JSON.stringify(item);

const merge = (user, company, key) => {
  if (key !== "update" && isObject(user) && isObject(company) && !isValueSpec(company)) {
    return {
      ...user,
      ...Object.fromEntries(
        Object.keys(company).map((name) => [name, merge(user[name], company[name], name)]),
      ),
    };
  }

  if (Array.isArray(user) && Array.isArray(company)) {
    return [...user.filter((item) => !company.map(identity).includes(identity(item))), ...company];
  }

  return company;
};

const withDefaults = (user, defaults) =>
  isObject(user) && isObject(defaults)
    ? {
        ...user,
        ...Object.fromEntries(
          Object.keys(defaults).map((name) => [name, withDefaults(user[name], defaults[name])]),
        ),
      }
    : (user ?? defaults);

const without = (value, [head, ...rest]) => {
  if (!isObject(value) || !Object.hasOwn(value, head)) {
    return value;
  }

  const { [head]: child, ...others } = value;

  return rest.length === 0 ? others : { ...others, [head]: without(child, rest) };
};

const filled = (path, repo, node) =>
  JSON.parse(
    readFileSync(path, "utf8")
      .replaceAll("{{repo}}", () => JSON.stringify(repo).slice(1, -1))
      .replaceAll("{{node}}", () => JSON.stringify(node).slice(1, -1)),
  );

const rejection = (file, target, pinata) => {
  const check =
    pinata === undefined
      ? { status: 0 }
      : spawnSync(pinata, ["config"], {
          cwd: homedir(),
          encoding: "utf8",
          env: { ...process.env, PINATA_USER_CONFIG: file },
          stdio: ["ignore", "ignore", "pipe"],
        });

  return check.status === 0
    ? undefined
    : `pinata rejects the merged config, so ${target} is unchanged:\n${(check.stderr ?? String(check.error)).replaceAll(file, () => target)}`;
};

const write = (path, before, after, pinata) => {
  const target = existsSync(path) ? realpathSync(path) : path;
  const draft = `${target}.${process.pid}.tmp`;
  const unchanged = existsSync(path) && JSON.stringify(before) === JSON.stringify(after);

  if (unchanged) {
    const rejected = rejection(target, target, pinata);

    if (rejected !== undefined) {
      throw new Error(rejected);
    }

    return;
  }

  mkdirSync(dirname(target), { recursive: true, mode: 0o700 });

  writeFileSync(draft, `${JSON.stringify(after, null, 2)}\n`, {
    mode: existsSync(target) ? statSync(target).mode & 0o777 : 0o600,
  });

  const rejected = rejection(draft, target, pinata);

  if (rejected !== undefined) {
    rmSync(draft, { force: true });

    throw new Error(rejected);
  }

  renameSync(draft, target);
};

const apply = ([config, fragment, removedKeys, repo, node, pinata]) => {
  const before = readJson(config, {});
  const kept = readJson(removedKeys, []).reduce(
    (value, path) => without(value, Array.isArray(path) ? path : path.split(".")),
    before,
  );

  write(config, before, merge(kept, filled(fragment, repo, node)), pinata);
};

const defaults = ([settings, fragment]) => {
  const before = readJson(settings, {});

  write(settings, before, withDefaults(before, readJson(fragment, {})));
};

const [action, ...args] = process.argv.slice(2);
const run = { apply, defaults }[action];

if (run === undefined) {
  process.stderr.write(
    "usage: merge-config.mjs apply <config> <fragment> <removed-keys> <repo> <node> <pinata> | defaults <settings> <fragment>\n",
  );

  process.exit(2);
}

try {
  run(args);
} catch (error) {
  process.stderr.write(`merge-config: ${error.message}\n`);

  process.exit(1);
}
