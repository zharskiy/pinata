import { join } from "node:path";
import { type Engine, type ImageInfo, installIdOf, LABELS } from "../engine/index.ts";
import { launcherRoot } from "../shared/index.ts";
import { buildProxy } from "./build-proxy.ts";
import { LOCK_DIR } from "./lockfile.ts";
import { CA_DIRS } from "./trust.ts";

export interface BuildContextInput {
  backend: Engine;
  stateDir: string;
  env?: Record<string, string | undefined>;
  progress?: (step: string) => void;
  signal?: AbortSignal;
}

export interface ContextBuild {
  tag: string;
  args: Record<string, string>;
  files: Record<string, string>;
}

export const imageAsset = (name: string) => join(launcherRoot(), "image", name);

export const buildInContext = async (
  input: BuildContextInput,
  build: ContextBuild,
  explain: (error: unknown) => never,
): Promise<ImageInfo> => {
  const proxy = buildProxy(input.env ?? {}, input.backend.hostAlias);
  const args = { ...proxy.args, ...build.args };
  const labels = { [LABELS.install]: installIdOf(input.stateDir) };
  const context = { files: build.files, folders: [...CA_DIRS, LOCK_DIR] };

  const buildImage = (pull: boolean) =>
    input.backend.buildImage(context, build.tag, {
      args,
      labels,
      progress: input.progress,
      signal: input.signal,
      pull,
    });

  return buildImage(true)
    .catch((error: unknown) => (input.signal?.aborted ? Promise.reject(error) : buildImage(false)))
    .catch(explain)
    .catch(proxy.failure);
};
