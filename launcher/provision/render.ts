import { lstat, mkdir, readdir, readFile, realpath, rm, stat } from "node:fs/promises";
import { join, posix } from "node:path";
import { PERMISSION_BITS } from "../../helpers/index.ts";
import { SUBAGENTS_AGENTS_DIR, SUBAGENTS_KNOWLEDGE_FILE } from "../config/index.ts";
import { GUEST_PROXY_HOST, GUEST_PROXY_PORT } from "../engine/index.ts";
import type { DerivedTools } from "../hostpi/index.ts";
import {
  jsonText,
  nonProxyHosts,
  RENDER_STATUS_FILE,
  stateLayout,
  withFileLock,
  writeLauncherFile,
} from "../shared/index.ts";
import { statusFile } from "./status.ts";
import { type HostSource, readHostEntries, type Tree } from "./tree.ts";
import type { RenderInput, RenderResult } from "./types.ts";

const RENDER_COPIED_ENTRIES = [
  SUBAGENTS_AGENTS_DIR,
  "prompts",
  "skills",
  "themes",
  "extensions",
  "AGENTS.md",
  "SYSTEM.md",
  "keybindings.json",
  SUBAGENTS_KNOWLEDGE_FILE,
] as const;

const AGENTS_SKILLS_KEY = "agents-skills";

const AGENTS_SKILLS_LABEL = "~/.agents/skills";

const FILE_MODE = 0o644;

const LOCK_TIMEOUT_MS = 30_000;

interface Existing {
  relative: string;
  directory: boolean;
}

const MAVEN_SETTINGS = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<settings xmlns="http://maven.apache.org/SETTINGS/1.0.0">',
  "  <proxies>",
  "    <proxy>",
  "      <id>pinata</id>",
  "      <active>true</active>",
  "      <protocol>http</protocol>",
  `      <host>${GUEST_PROXY_HOST}</host>`,
  `      <port>${GUEST_PROXY_PORT}</port>`,
  `      <nonProxyHosts>${nonProxyHosts(GUEST_PROXY_HOST)}</nonProxyHosts>`,
  "    </proxy>",
  "  </proxies>",
  "</settings>",
  "",
].join("\n");

export const gitValue = (text: string) =>
  `"${text
    .replace(/[\r\n]+/g, " ")
    .replaceAll("\\", "\\\\")
    .replaceAll('"', '\\"')}"`;

const gitIdentity = (git: DerivedTools["git"]) => {
  const entries = (["name", "email"] as const).flatMap((key) => {
    const value = git[key];

    return value === undefined || value === "" ? [] : [`\t${key} = ${gitValue(value)}`];
  });

  return entries.length === 0 ? [] : ["[user]", ...entries];
};

const gitConfig = (tools: DerivedTools) => [
  "[core]",
  "\tcheckStat = minimal",
  "\ttrustctime = false",
  ...gitIdentity(tools.git),
];

const lines = (items: string[]) => Buffer.from(`${items.join("\n")}\n`);

const toolFiles = (tools: DerivedTools): Array<[string, Buffer]> => [
  ["tools/m2-settings.xml", Buffer.from(MAVEN_SETTINGS)],
  ["tools/gitconfig", lines(gitConfig(tools))],
];

export const hostAgentsSkillsDir = (hostHome: string) => join(hostHome, ".agents", "skills");

const realDirectory = async (path: string) => {
  const info = await stat(path).catch(() => undefined);

  return info?.isDirectory() ? realpath(path) : undefined;
};

const hostSources = async (input: RenderInput): Promise<HostSource[]> => {
  const agentsSkills = hostAgentsSkillsDir(input.hostHome);
  const agentsSkillsRoot = await realDirectory(agentsSkills);

  return [
    ...RENDER_COPIED_ENTRIES.map((name) => ({
      path: join(input.hostAgentDir, name),
      key: name,
      label: name,
      agentsSkillsRoot: name === "skills" ? agentsSkillsRoot : undefined,
    })),
    { path: agentsSkills, key: AGENTS_SKILLS_KEY, label: AGENTS_SKILLS_LABEL },
  ];
};

const desiredTree = async (input: RenderInput): Promise<{ tree: Tree; notices: string[] }> => {
  const copied = await readHostEntries(await hostSources(input), input.guard);
  const files = input.derived.files;
  const rendered: Array<[string, unknown]> = [
    ["auth.json", files["auth.json"]],
    ["models.json", files["models.json"]],
    ["mcp.json", files["mcp.json"]],
  ];

  const tree: Tree = new Map([
    ...rendered.map(([name, value]): [string, { data: Buffer; mode: number }] => [
      name,
      { data: Buffer.from(jsonText(value)), mode: FILE_MODE },
    ]),
    [RENDER_STATUS_FILE, { data: statusFile(input.status), mode: FILE_MODE }],
    ...toolFiles(input.derived.tools).map(([name, data]): [string, { data: Buffer; mode: number }] => [
      name,
      { data, mode: FILE_MODE },
    ]),
    ...copied.tree,
  ]);

  return { tree, notices: copied.notices };
};

const listExisting = async (dir: string, relative: string): Promise<Existing[]> => {
  const names = await readdir(join(dir, relative)).catch(() => []);
  const nested = await Promise.all(
    names.map(async (name) => {
      const path = posix.join(relative, name);
      const info = await lstat(join(dir, path));

      return info.isDirectory() && !info.isSymbolicLink()
        ? [{ relative: path, directory: true }, ...(await listExisting(dir, path))]
        : [{ relative: path, directory: false }];
    }),
  );

  return nested.flat();
};

const ancestorsOf = (path: string): string[] => {
  const parent = posix.dirname(path);

  return parent === "." ? [] : [parent, ...ancestorsOf(parent)];
};

const removeStale = async (dir: string, tree: Tree) => {
  const directories = new Set([...tree.keys()].flatMap(ancestorsOf));
  const existing = await listExisting(dir, "");
  const stale = existing.filter((entry) =>
    entry.directory ? !directories.has(entry.relative) : !tree.has(entry.relative),
  );

  await Promise.all(stale.map((entry) => rm(join(dir, entry.relative), { recursive: true, force: true })));
};

const isCurrent = async (path: string, data: Buffer, mode: number) => {
  const info = await lstat(path).catch(() => undefined);

  if (
    info === undefined ||
    !info.isFile() ||
    (info.mode & PERMISSION_BITS) !== mode ||
    info.size !== data.length
  ) {
    return false;
  }

  return (await readFile(path)).equals(data);
};

const writeChanged = async (dir: string, tree: Tree) => {
  await Promise.all(
    [...tree].map(async ([relative, file]) => {
      const path = join(dir, relative);

      if (!(await isCurrent(path, file.data, file.mode))) {
        await writeLauncherFile(path, file.data, { mode: file.mode });
      }
    }),
  );
};

export const renderAgentDir = async (input: RenderInput): Promise<RenderResult & { notices: string[] }> => {
  const { render: renderDir, renderLock } = stateLayout(input.stateDir);
  const { tree, notices } = await desiredTree(input);

  await mkdir(renderDir, { recursive: true });

  await withFileLock(
    renderLock,
    async () => {
      await removeStale(renderDir, tree);

      await writeChanged(renderDir, tree);
    },
    { timeoutMs: LOCK_TIMEOUT_MS },
  );

  return { renderDir, notices };
};
