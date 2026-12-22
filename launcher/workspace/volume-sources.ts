import { resolve } from "node:path";
import { pathsOverlap } from "../../shared/helpers/index.ts";
import { expandHome, LauncherError, printable, realOrResolvedSync } from "../shared/index.ts";
import { pathRefusal, type RootGuardContext, type RootProblem, shareProblem } from "./roots.ts";

interface SourceContext extends RootGuardContext {
  roots: string[];
}

export interface VolumeSource {
  index: number;
  written: string;
  requested: string;
  source: string;
}

const realOf = (path: string, home: string) => realOrResolvedSync(resolve(expandHome(path, home)));

const COPY_HINT = "copy a folder other than the home dir, apart from the paths the sandbox protects";

const copyRefusal = (key: string, written: string, problem: RootProblem) => {
  if (problem.kind === "home") {
    return new LauncherError(
      `config: ${key}: ${printable(written)} is the home dir or holds it, which would copy all of it into the sandbox`,
      COPY_HINT,
    );
  }

  return problem.kind === "inside" || problem.kind === "holds"
    ? new LauncherError(
        `config: ${key}: ${printable(written)} overlaps ${problem.name} (${problem.path}), which must not enter the sandbox`,
        COPY_HINT,
      )
    : pathRefusal(key, COPY_HINT, written, problem);
};

const overlapping = (source: string, roots: string[]) => roots.find((root) => pathsOverlap(source, root));

const volumeSource = (written: string, index: number, context: SourceContext): VolumeSource => {
  const requested = resolve(expandHome(written, context.home));
  const source = realOrResolvedSync(requested);
  const key = `mounts.volumes[${index}].source`;
  const problem = shareProblem(source, context);

  if (problem !== undefined) {
    throw copyRefusal(key, written, problem);
  }

  const root = overlapping(
    source,
    context.roots.map((path) => realOf(path, context.home)),
  );

  if (root !== undefined) {
    throw new LauncherError(
      `config: ${key}: ${printable(written)} overlaps ${printable(root)}, which the sandbox already mounts`,
      "copy a folder apart from the folders the sandbox already mounts",
    );
  }

  return { index, written, requested, source };
};

export const hostVolumeSources = (volumes: Array<string | { source: string }>, context: SourceContext) =>
  volumes.flatMap((entry, index) =>
    typeof entry === "string" ? [] : [volumeSource(entry.source, index, context)],
  );
