import { randomBytes } from "node:crypto";
import { mkdir, rm, rmdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { type Backend, type ImageInfo, installIdOf, LABELS } from "../backend/index.ts";
import type { SandboxConfig } from "../config/index.ts";
import { launcherRoot, stateLayout } from "../shared/index.ts";
import { buildProxy } from "./build-proxy.ts";
import { CA_DIRS } from "./trust.ts";

export interface BuildContextInput {
  backend: Backend;
  config: SandboxConfig;
  stateDir: string;
  env?: Record<string, string | undefined>;
  progress?: (step: string) => void;
}

interface ContextBuild {
  tag: string;
  args: Record<string, string>;
  files: Record<string, string>;
}

export const imageAsset = (name: string) => join(launcherRoot(), "image", name);

const writeContext = async (dir: string, files: Record<string, string>) => {
  await Promise.all(CA_DIRS.map((name) => mkdir(join(dir, name), { recursive: true })));

  await Promise.all(
    Object.entries(files).map(async ([name, text]) => {
      await mkdir(dirname(join(dir, name)), { recursive: true });

      await writeFile(join(dir, name), text);
    }),
  );
};

export const buildInContext = async (input: BuildContextInput, build: ContextBuild): Promise<ImageInfo> => {
  const contextDir = stateLayout(input.stateDir).buildContext(`build-${randomBytes(4).toString("hex")}`);

  try {
    await writeContext(contextDir, build.files);

    const proxy = buildProxy(input.env ?? {});
    const args = { ...proxy.args, ...build.args };
    const labels = { [LABELS.install]: installIdOf(input.stateDir) };

    return await input.backend
      .buildImage(contextDir, build.tag, { args, labels, progress: input.progress })
      .catch(proxy.failure);
  } finally {
    await rm(contextDir, { recursive: true, force: true });

    await rmdir(stateLayout(input.stateDir).build).catch(() => undefined);
  }
};
