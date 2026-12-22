import { errorMessage, isPlainObject, isWithin } from "../../shared/helpers/index.ts";
import {
  GUEST_HOME,
  guestReservedOver,
  HOST_MCP_NAME,
  isLauncherSetVariable,
  LauncherError,
  printable,
  referenceProblem,
} from "../shared/index.ts";
import { agentFileProblem } from "./agent-files.ts";
import { MAX_PORT, parseHostEntry } from "./egress-entry.ts";
import { removedKeyProblem } from "./removed-keys.ts";
import {
  at,
  type Check,
  firstProblem,
  joinPath,
  keyPath,
  type ListCheck,
  named,
  type ObjectCheck,
  type ObjectSpec,
  objectProblem,
  type Problem,
  problemOf,
  type Spec,
  shape,
} from "./shape.ts";
import type { UserConfig, VolumeEntry } from "./types.ts";
import {
  MAX_WRITE_BACK_CHARS,
  SETTINGS_FILE_NAME,
  type UserValueSpec,
  writeBackFileProblem,
} from "./write-back-table.ts";

const VARIABLE = /^[A-Za-z_][A-Za-z0-9_]*$/;

const FINGERPRINT = /^([0-9A-Fa-f]:?){63}[0-9A-Fa-f]$/;

const RULE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

const PLACEHOLDER = /^(?:sk-)?pinata-./;

const APT_PACKAGE = /^[a-z0-9][a-z0-9+.-]*(=[A-Za-z0-9.+:~-]+)?$/;

const PRIVATE_HOME_PATHS = [
  ".pi",
  ".ssh",
  ".gnupg",
  ".aws",
  ".docker",
  ".colima",
  ".kube",
  ".config",
  ".local/bin",
];

const VOLUME_NAME = /^[a-z0-9][a-z0-9._-]{0,62}$/;

const nonEmpty: Check = (value) => (value.trim() === "" ? "must not be empty" : undefined);

const hostName: Check = (value) => {
  const entry = parseHostEntry(value, false);

  return "problem" in entry ? entry.problem : undefined;
};

const variable: Check = (value) => (VARIABLE.test(value) ? undefined : "is not an environment variable name");

const settableVariable: Check = (value) =>
  variable(value) ?? (isLauncherSetVariable(value) ? "is set by pinata and cannot be set" : undefined);

const withoutNul: Check = (value) => (value.includes("\0") ? "must not contain a NUL character" : undefined);

const settableValue: Check = (value) => withoutNul(value) ?? referenceProblem(value);

const absolutePath: Check = (value) =>
  value.startsWith("/") || value === "~" || value.startsWith("~/")
    ? undefined
    : "must be an absolute path or start with ~/";

const workspaceRootPath: Check = (value) =>
  value === "~" || value === "~/"
    ? "is the home dir, which would share all of it with the sandbox VM"
    : absolutePath(value);

const withoutTrailingSlash = (value: string) => value.replace(/\/$/, "");

const pathSegments = (value: string) => withoutTrailingSlash(value).split("/").slice(1);

export const guestPathOf = (target: string) =>
  target.startsWith("~/")
    ? `${GUEST_HOME}/${pathSegments(target).join("/")}`
    : withoutTrailingSlash(target) || "/";

const privateHomeDir = (value: string) => {
  const path = pathSegments(value).join("/");

  return PRIVATE_HOME_PATHS.find((dir) => path === dir || path.startsWith(`${dir}/`));
};

const guestTarget: Check = (value) => {
  if (!value.startsWith("/") && !value.startsWith("~/")) {
    return "must be an absolute path or start with ~/";
  }

  if (pathSegments(value).some((segment) => segment === "" || segment === "." || segment === "..")) {
    return "must not hold empty, . or .. segments";
  }

  const privateDir = value.startsWith("~/") ? privateHomeDir(value) : undefined;

  if (privateDir !== undefined) {
    return `must not be or lie under ~/${privateDir}`;
  }

  if (value.startsWith("/") && isWithin(value, GUEST_HOME)) {
    return `lies in ${GUEST_HOME}; write it as ~/${pathSegments(value).slice(2).join("/")}`;
  }

  const reserved = guestReservedOver(guestPathOf(value));

  return reserved === undefined ? undefined : `overlaps ${reserved}, which the sandbox needs`;
};

const volumeName: Check = (value) =>
  VOLUME_NAME.test(value) ? undefined : "must be lowercase letters, digits, dot, dash or underscore";

const fingerprint: Check = (value) =>
  FINGERPRINT.test(value) ? undefined : "must be 64 hex digits, colons optional";

const ruleId: Check = (value) =>
  RULE_ID.test(value) ? undefined : "must be letters, digits, dot, dash or underscore";

const placeholder: Check = (value) =>
  PLACEHOLDER.test(value) ? undefined : "must start with pinata- or sk-pinata-";

const mcpServerName: Check = (value) =>
  HOST_MCP_NAME.test(value) ? undefined : "is not an MCP server name (letters, digits, _ and -, at most 63)";

const aptPackage: Check = (value) => (APT_PACKAGE.test(value) ? undefined : "must be a package name");

const notEmptyList: ListCheck = (value) => (value.length === 0 ? "must not be empty" : undefined);

const command: ListCheck = (value) => {
  if (value.length === 0) {
    return "must not be empty";
  }

  return String(value[0]).trim() === "" ? "must name a command first" : undefined;
};

const firstDuplicate = <T>(values: T[]) => values.find((value, index) => values.indexOf(value) !== index);

const firstNested = (paths: string[]) =>
  paths.find((path) => paths.some((other) => other !== path && isWithin(path, other)));

const uniqueIds: ListCheck = (value) =>
  firstDuplicate(value.map((item) => fieldOf(item, "id"))) === undefined ? undefined : "has a duplicate id";

const text = (check?: Check): Spec => ({ type: "string", check });

const namedText = (check: Check): Spec => ({ type: "string", check, named: true });

const list = (check?: Check): Spec => ({ type: "array", items: text(check) });

const namedList = (check: Check): Spec => ({ type: "array", items: namedText(check) });

const positive: Spec = { type: "number", exclusiveMinimum: 0 };

const flag: Spec = { type: "boolean" };

const ARGV: Spec = { type: "array", items: text(withoutNul), check: command };

const CREDENTIAL_RULE = shape(
  {
    id: text(ruleId),
    host: text(hostName),
    placeholder: text(placeholder),
    secret: shape({ command: { type: "array", items: text(nonEmpty), check: notEmptyList } }, ["command"]),
  },
  ["id", "host", "placeholder", "secret"],
);

const EXTRA_CA = shape({ sha256: text(fingerprint) }, ["sha256"]);

const WRITE_BACK_KEY = /^[A-Za-z][A-Za-z0-9_-]*$/;

const MAX_KEY_CHARS = 100;

type UserValueType = UserValueSpec["type"];

const scalarProblem = (value: unknown, path: string): Problem | undefined => {
  if (typeof value === "string") {
    return at(
      path,
      value.length > MAX_WRITE_BACK_CHARS ? `must be at most ${MAX_WRITE_BACK_CHARS} characters` : undefined,
    );
  }

  return typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))
    ? undefined
    : { path, problem: "must be a string, a number or true or false" };
};

const typed = (properties: Record<string, Spec>, required: readonly string[] = []) =>
  shape({ type: text(), ...properties }, ["type", ...required]);

const VALUE_SPECS: Record<UserValueType, ObjectSpec> = {
  string: typed({}),
  enum: typed(
    { values: { type: "array", items: { type: "custom", problem: scalarProblem }, check: notEmptyList } },
    ["values"],
  ),
  json: typed({}),
};

const VALUE_TYPES = Object.keys(VALUE_SPECS) as UserValueType[];

const isValueType = (value: unknown): value is UserValueType => VALUE_TYPES.includes(value as UserValueType);

const valueSpecAt = (value: unknown, path: string): Problem | undefined => {
  if (!isPlainObject(value)) {
    return { path, problem: "must be an object" };
  }

  return isValueType(value.type)
    ? objectProblem(VALUE_SPECS[value.type], value, path)
    : { path: joinPath(path, "type"), problem: `must be one of ${VALUE_TYPES.join(", ")}` };
};

const addedKeyProblem = (key: string) =>
  WRITE_BACK_KEY.test(key) && key.length <= MAX_KEY_CHARS
    ? undefined
    : "must be a key name of letters, digits, dash or underscore, starting with a letter";

const addedKeyAt = (key: string, spec: unknown, path: string) =>
  firstProblem([() => at(path, addedKeyProblem(key)), () => valueSpecAt(spec, path)]);

const addedFileProblem = (file: string) =>
  file === SETTINGS_FILE_NAME
    ? "takes no added keys; only its built-in keys are written back"
    : writeBackFileProblem(file);

const addedFileAt = (file: string, keys: unknown, path: string): Problem | undefined => {
  const fileProblem = addedFileProblem(file);

  if (fileProblem !== undefined) {
    return { path, problem: fileProblem };
  }

  return isPlainObject(keys)
    ? firstProblem(
        Object.entries(keys).map(
          ([key, spec]) =>
            () =>
              addedKeyAt(key, spec, keyPath(path, key)),
        ),
      )
    : { path, problem: "must be an object" };
};

const addAt = (value: unknown, path: string): Problem | undefined =>
  isPlainObject(value)
    ? firstProblem(
        Object.entries(value).map(
          ([file, keys]) =>
            () =>
              addedFileAt(file, keys, keyPath(path, file)),
        ),
      )
    : { path, problem: "must be an object" };

const VOLUME = shape({ target: namedText(guestTarget), source: namedText(absolutePath) }, [
  "target",
  "source",
]);

const volumeAt = (value: unknown, path: string): Problem | undefined =>
  typeof value === "string" ? at(path, named(value, guestTarget(value))) : problemOf(VOLUME, value, path);

const targetOf = (entry: unknown) => String(isPlainObject(entry) ? entry.target : entry);

const apartTargets: ListCheck = (value) => {
  const targets = value.map((entry) => guestPathOf(targetOf(entry)));
  const duplicate = firstDuplicate(targets);

  if (duplicate !== undefined) {
    return `lists the target ${duplicate} twice`;
  }

  const nested = firstNested(targets);

  return nested === undefined ? undefined : `lists the target ${nested} inside another target`;
};

const WRITE_BACK = shape({ enabled: flag, add: { type: "custom", problem: addAt } });

export const VM_BOUNDS = {
  cpus: { min: 1, max: 64 },
  memoryGiB: { min: 2, max: 256 },
  diskGiB: { min: 20, max: 2048 },
} as const;

const wholeWithin = (minimum: number, maximum: number): Spec => ({
  type: "number",
  minimum,
  maximum,
  integer: true,
});

const RESOURCE_BOUNDS = {
  pids: { min: 256, max: 4194304 },
  openFiles: { min: 1024, max: 1048576 },
  shmMiB: { min: 1, max: VM_BOUNDS.memoryGiB.max * 1024 },
} as const;

const serviceMemoryOf = (services: unknown) =>
  (Array.isArray(services) ? services : []).reduce<number>(
    (sum, service) =>
      sum + (isPlainObject(service) && typeof service.memoryGiB === "number" ? service.memoryGiB : 0),
    0,
  );

const memoryWithinVm = (services: number, vm: number | undefined, vmName: string) => {
  if (vm === undefined || services <= vm) {
    return undefined;
  }

  return `the services' memoryGiB ${services} is larger than ${vmName}; the agent and every service share the VM`;
};

export const defaultVmMemoryProblem = (
  config: { services: Array<{ memoryGiB?: number }> },
  defaultGiB: number,
) =>
  memoryWithinVm(
    serviceMemoryOf(config.services),
    defaultGiB,
    `the ${defaultGiB} GiB the VM gets by default on this Mac (vm.memoryGiB is not set)`,
  );

const configCheck: ObjectCheck = (value) => {
  const memoryGiB = fieldOf(value.vm, "memoryGiB");
  const vm = typeof memoryGiB === "number" ? memoryGiB : undefined;

  return memoryWithinVm(serviceMemoryOf(value.services), vm, `vm.memoryGiB ${vm}`);
};

const SERVICE_NAME = /^[a-z][a-z0-9-]{0,30}$/;

const MAX_READY_SECONDS = 3600;

const serviceName: Check = (value) =>
  SERVICE_NAME.test(value)
    ? undefined
    : "must start with a lowercase letter and hold at most 31 lowercase letters, digits or dashes";

const MOUNT_SEPARATORS = /[:,]/;

const servicePath: Check = (value) => {
  if (!value.startsWith("/") || value === "/") {
    return "must be an absolute path other than /";
  }

  if (MOUNT_SEPARATORS.test(value)) {
    return "must not hold : or , (the container engine reads them as separators)";
  }

  return value
    .slice(1)
    .split("/")
    .some((segment) => segment === "" || segment === "." || segment === "..")
    ? "must be a normalised path: no trailing slash and no empty, . or .. segments"
    : undefined;
};

const SERVICE_TMP = "/tmp";

const pathsApart: ObjectCheck = (value) => {
  const volumes = Array.isArray(value.volumes) ? value.volumes : [];
  const paths = [SERVICE_TMP, ...volumes.map(targetOf)];
  const duplicate = firstDuplicate(paths);

  if (duplicate !== undefined) {
    return `lists ${duplicate} twice (${SERVICE_TMP} is always a tmpfs)`;
  }

  const nested = firstNested(paths);

  return nested === undefined ? undefined : `lists ${nested} inside another volume target or ${SERVICE_TMP}`;
};

const SERVICE: ObjectSpec = {
  ...shape(
    {
      name: text(serviceName),
      command: ARGV,
      volumes: {
        type: "array",
        items: shape({ name: text(volumeName), target: namedText(servicePath) }, ["name", "target"]),
      },
      ready: shape(
        {
          command: ARGV,
          timeoutSeconds: wholeWithin(1, MAX_READY_SECONDS),
        },
        ["command"],
      ),
      memoryGiB: positive,
      ports: { type: "array", items: wholeWithin(1, MAX_PORT) },
    },
    ["name", "command"],
  ),
  check: pathsApart,
};

const fieldOf = (entry: unknown, key: string) => (isPlainObject(entry) ? entry[key] : undefined);

const distinctServiceNames: ListCheck = (value) => {
  const duplicate = firstDuplicate(value.map((service) => fieldOf(service, "name")));

  return duplicate === undefined ? undefined : `names the service ${String(duplicate)} twice`;
};

const distinctPorts: ListCheck = (value) => {
  const ports = value.flatMap((service) => {
    const listed = fieldOf(service, "ports");

    return Array.isArray(listed) ? listed : [];
  });
  const duplicate = firstDuplicate(ports);

  return duplicate === undefined ? undefined : `lists the port ${String(duplicate)} twice`;
};

const servicesCheck: ListCheck = (value) => distinctServiceNames(value) ?? distinctPorts(value);

const CONFIG_SPEC: ObjectSpec = {
  type: "object",
  check: configCheck,
  properties: {
    $schema: text(),
    image: shape({
      packages: namedList(aptPackage),
      dockerfile: namedText(absolutePath),
      lockfile: namedText(absolutePath),
    }),
    credentials: shape({
      rules: { type: "array", items: CREDENTIAL_RULE, check: uniqueIds },
    }),
    egress: shape({
      allow: list(hostName),
      privateHosts: list(hostName),
      hostMcp: namedList(mcpServerName),
    }),
    tls: shape({ extraCa: { type: "array", items: EXTRA_CA } }),
    workspaceRoot: namedText(workspaceRootPath),
    mounts: shape({
      volumes: {
        type: "array",
        items: { type: "custom", problem: volumeAt, keys: VOLUME },
        check: apartTargets,
      },
    }),
    env: {
      type: "object",
      properties: {
        set: { type: "map", key: settableVariable, value: text(settableValue) },
      },
    },
    resources: {
      type: "object",
      properties: {
        pids: wholeWithin(RESOURCE_BOUNDS.pids.min, RESOURCE_BOUNDS.pids.max),
        openFiles: wholeWithin(RESOURCE_BOUNDS.openFiles.min, RESOURCE_BOUNDS.openFiles.max),
        shmMiB: wholeWithin(RESOURCE_BOUNDS.shmMiB.min, RESOURCE_BOUNDS.shmMiB.max),
      },
    },
    vm: shape({
      cpus: wholeWithin(VM_BOUNDS.cpus.min, VM_BOUNDS.cpus.max),
      memoryGiB: wholeWithin(VM_BOUNDS.memoryGiB.min, VM_BOUNDS.memoryGiB.max),
      diskGiB: wholeWithin(VM_BOUNDS.diskGiB.min, VM_BOUNDS.diskGiB.max),
    }),
    writeBack: WRITE_BACK,
    agentFiles: namedList(agentFileProblem),
    setup: { type: "array", items: ARGV },
    services: { type: "array", items: SERVICE, check: servicesCheck },
    update: shape({ check: ARGV, command: ARGV }),
    daily: { type: "array", items: ARGV },
  },
};

const normalizedVolume = (entry: string | VolumeEntry) =>
  typeof entry === "string"
    ? withoutTrailingSlash(entry)
    : { ...entry, target: withoutTrailingSlash(entry.target) };

const normalized = (config: UserConfig): UserConfig => {
  const volumes = config.mounts?.volumes;

  return volumes === undefined
    ? config
    : { ...config, mounts: { ...config.mounts, volumes: volumes.map(normalizedVolume) } };
};

export const validateConfig = (value: unknown): UserConfig => {
  const removed = removedKeyProblem(value);

  if (removed !== undefined) {
    throw new LauncherError(`config: ${printable(removed)}`);
  }

  const found = problemOf(CONFIG_SPEC, value, "");

  if (found !== undefined) {
    const message = found.path === "" ? found.problem : `${found.path} ${found.problem}`;

    throw new LauncherError(`config: ${printable(message)}`);
  }

  return normalized(value as UserConfig);
};

export const configProblem = (value: unknown) => {
  try {
    validateConfig(value);

    return undefined;
  } catch (error) {
    return errorMessage(error);
  }
};

const keysOf = (spec: Spec, path: string): string[] => {
  if (spec.type === "object") {
    return Object.entries(spec.properties).flatMap(([key, child]) => [
      joinPath(path, key),
      ...keysOf(child, joinPath(path, key)),
    ]);
  }

  if (spec.type === "custom") {
    return spec.keys === undefined ? [] : keysOf(spec.keys, path);
  }

  return spec.type === "array" ? keysOf(spec.items, `${path}[]`) : [];
};

export const configKeys = () => keysOf(CONFIG_SPEC, "");
