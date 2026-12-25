import type { WriteBackTable } from "../config/index.ts";
import type { Engine } from "../engine/index.ts";
import type { DerivedSandboxPi } from "../hostpi/index.ts";

export interface SandboxStatusInput {
  resources: {
    pids: number;
    openFiles?: number;
    shmMiB?: number;
  };
  volumes: string[];
  setup: string[][];
  services: Array<{ name: string; command: string[]; ready?: string[]; ports: number[] }>;
}

export interface HostLinkGuard {
  writable: (real: string) => string | undefined;
  link: (real: string) => string | undefined;
}

export interface RenderInput {
  stateDir: string;
  hostAgentDir: string;
  hostHome: string;
  agentFiles: readonly string[];
  workspaceRoot: string;
  derived: DerivedSandboxPi;
  status: SandboxStatusInput;
  guard: HostLinkGuard;
}

export interface RenderResult {
  renderDir: string;
}

export interface SyncInput {
  backend: Engine;
  containerId: string;
  stateDir: string;
  hostAgentDir: string;
  workspaceRoot: string;
  allowlist: WriteBackTable;
  copied: readonly string[];
  hostHome?: string;
  lockfile?: string;
  seenChangelog?: string;
  refreshPackages?: boolean;
  othersLive?: () => Promise<boolean>;
  readTimeoutMs?: number;
  removeTimeoutMs?: number;
}

export interface PackageChanges {
  sources: string[];
  changed: string[];
}

export interface SyncResult {
  notices: string[];
  changes: string[];
  packages?: PackageChanges;
}
