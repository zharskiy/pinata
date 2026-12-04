import { installIdOf } from "../engine/index.ts";
import { KEPT_NAME_HASH, repoHash, sha256Hex, shortHash } from "../shared/index.ts";

const shortRepoHash = (repoRoot: string) => shortHash(repoHash(repoRoot));

const pathHash = (path: string) => shortHash(sha256Hex(path), KEPT_NAME_HASH);

export const containerName = (repoRoot: string, launchId: string) =>
  `pinata-${shortRepoHash(repoRoot)}-${launchId}`;

export const agentVolumeName = (install: string) => `pinata-agent-${install}`;

export const configVolumeName = (stateDir: string, identity: string) =>
  `pinata-shared-${installIdOf(stateDir)}-${pathHash(identity)}`;

export const podName = (install: string) => `pinata-pod-${install}`;

export const serviceContainerName = (install: string, service: string) =>
  `pinata-service-${install}-${service}`;
