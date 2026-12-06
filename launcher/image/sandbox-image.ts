import { rm } from "node:fs/promises";
import type { SandboxConfig } from "../config/index.ts";
import type { Engine } from "../engine/index.ts";
import { stateLayout, withFileLock, withFileLockIfFree } from "../shared/index.ts";
import { buildSandboxImage, sandboxInputs } from "./build.ts";
import type { ContextBuild } from "./context.ts";
import { removeStaleImages } from "./prune.ts";
import { recordedImage, recordImage } from "./record.ts";

export interface SandboxImageInput {
  backend: Engine;
  config: SandboxConfig;
  stateDir: string;
  env?: Record<string, string | undefined>;
  trustPem?: string;
  proxyCaPem?: string;
  piVersion: string;
  preparing?: () => void;
  waiting?: () => void;
  progress?: (step: string) => void;
  signal?: AbortSignal;
}

export interface SandboxImage {
  reference: string;
  digest: string;
  id: string;
}

const BUILD_LOCK_TIMEOUT_MS = 60 * 60 * 1000;

const builtImage = (input: SandboxImageInput, inputs: ContextBuild) => {
  input.preparing?.();

  return buildSandboxImage(input, inputs);
};

const preparedImage = async (input: SandboxImageInput): Promise<SandboxImage> => {
  const trustPem = input.config.tls.extraCa.length === 0 ? undefined : input.trustPem;
  const inputs = await sandboxInputs({ ...input, trustPem });
  const previous = await recordedImage(input.stateDir);
  const reused = await input.backend.resolveImage(inputs.tag).catch(() => undefined);
  const image = reused ?? (await builtImage(input, inputs));

  await recordImage(input.stateDir, { tag: inputs.tag, id: image.id });

  if (reused === undefined || previous?.tag !== inputs.tag) {
    await removeStaleImages(input.backend, input.stateDir).catch(() => undefined);
  }

  return { reference: inputs.tag, digest: image.digest, id: image.id };
};

export const ensureSandboxImage = (input: SandboxImageInput): Promise<SandboxImage> =>
  withFileLock(stateLayout(input.stateDir).buildLock, () => preparedImage(input), {
    timeoutMs: BUILD_LOCK_TIMEOUT_MS,
    onWait: input.waiting,
    signal: input.signal,
  });

export const removeBuildLeftovers = (stateDir: string) =>
  withFileLockIfFree(stateLayout(stateDir).buildLock, () =>
    rm(stateLayout(stateDir).build, { recursive: true, force: true }),
  );
