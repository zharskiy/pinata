import { stat } from "node:fs/promises";
import { join, sep } from "node:path";
import {
  findServers,
  loopbackSseUrls,
  MIGRATORS,
  type Migrator,
  planImport,
} from "../../../common/mcp-migrate/index.ts";
import {
  errorMessage,
  isWithin,
  readText,
  realOrResolved,
  realOrResolvedSync,
  writeFileAtomic,
} from "../../shared/index.ts";
import { sandboxWriteRoots } from "../../workspace/index.ts";
import { type CliDeps, hostAgentDirOf } from "../core/deps.ts";
import { sandboxReachOf } from "../core/host-pi.ts";
import { type Steps, tilde } from "../core/steps.ts";
import { withoutControls } from "../prompt/style.ts";
import { workingUrls } from "./mcp-probe.ts";

const NEW_MODE = 0o600;

const modeOf = (path: string) =>
  stat(path).then(
    (info) => info.mode & 0o777,
    () => NEW_MODE,
  );

const outsideSandbox = (migrator: Migrator, roots: string[], steps: Steps): Migrator => ({
  ...migrator,
  files: (scope, places) =>
    migrator.files(scope, places).filter((file) => {
      const paths = [file.path, realOrResolvedSync(file.path)];
      const writable = roots.some((root) => paths.some((path) => isWithin(path, root)));

      if (writable) {
        steps.warn(
          `${withoutControls(file.label)} is in a folder a sandbox can write; its MCP servers were not imported`,
        );
      }

      return !writable;
    }),
});

const importServers = async (deps: CliDeps, steps: Steps) => {
  const places = { home: deps.home, cwd: deps.cwd, env: deps.env };
  const roots = await sandboxWriteRoots(await sandboxReachOf(deps));
  const found = MIGRATORS.map((migrator) =>
    findServers(outsideSandbox(migrator, roots, steps), "user", places),
  );

  found
    .flatMap((each) => each.problems)
    .forEach((problem) => {
      const shown = problem.split(`${deps.home}${sep}`).join(`~${sep}`);

      steps.warn(`${withoutControls(shown)}; its MCP servers were not imported`);
    });

  const origins = found.flatMap((each) => each.origins);
  const sourced = origins.some((origin) => Object.keys(origin.servers).length > 0);
  const file = join(hostAgentDirOf(deps), "mcp.json");
  const label = tilde(deps, file);
  const real = await realOrResolved(file);
  const text = await readText(real).catch(() => null);
  const urls = text === null ? [] : loopbackSseUrls(origins, text ?? "");

  if (!sourced && urls.length === 0) {
    return;
  }

  if (text === null) {
    steps.warn(`${label}: cannot be read; no MCP servers imported`);

    return;
  }

  const plan = planImport(origins, { label, text }, places, await workingUrls(urls));

  if (plan.error) {
    steps.warn(
      `${withoutControls(plan.error)}; no MCP servers imported, fix it and run pinata install again`,
    );

    return;
  }

  plan.skipped
    .filter((skip) => !skip.present)
    .forEach(({ name, origin, reason }) => {
      steps.note(withoutControls(`Skipped MCP server ${name} from ${origin}: ${reason}`));
    });

  if (plan.text === undefined) {
    return;
  }

  try {
    await writeFileAtomic(real, plan.text, { mode: await modeOf(real) });
  } catch (error) {
    steps.warn(
      `${label}: cannot be written (${withoutControls(errorMessage(error))}); no MCP servers imported`,
    );

    return;
  }

  if (plan.added.length > 0) {
    const names = plan.added.map((entry) => entry.name).join(", ");
    const sources = [...new Set(plan.added.map((entry) => entry.origin))].join(", ");

    steps.done(`Imported MCP servers ${names} from ${withoutControls(sources)} into ${label}`);

    plan.added
      .flatMap((entry) => entry.notes.map((note) => `  ${entry.name}: ${withoutControls(note)}`))
      .forEach((line) => {
        steps.note(line);
      });
  }

  (plan.repaired ?? []).forEach(({ name, from, to }) => {
    steps.done(
      withoutControls(
        `Repaired MCP server ${name} in ${label}: url ${from} became ${to}, which answered as an MCP server`,
      ),
    );
  });
};

export const importMcpServers = (deps: CliDeps, steps: Steps) =>
  importServers(deps, steps).catch((error) => {
    steps.warn(`MCP import failed (${withoutControls(errorMessage(error))}); no MCP servers imported`);
  });
