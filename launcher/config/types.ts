import type { UserValueSpec } from "./write-back-table.ts";

export interface FileSecret {
  file: string;
  key: string;
}

export type SecretRef =
  | { env: string }
  | FileSecret
  | { command: string[] }
  | { piAuth: string; bearer?: true }
  | { mcpOAuth: { server: string; url: string } };

interface RuleTarget {
  id: string;
  host: string;
  port?: number;
}

export type RuleBody = {
  placeholder: string;
  secret: SecretRef;
} & ({ header?: undefined; template?: undefined } | { header: string; template: string });

export type CredentialRule = RuleTarget & RuleBody;

interface UserCredentialRule {
  id: string;
  host: string;
  placeholder: string;
  secret: { command: string[] };
}

export interface ExtraCa {
  sha256: string;
}

interface EgressConfig {
  allow: string[];
  privateHosts: string[];
  hostMcp: string[];
}

interface ImageConfig {
  packages?: string[];
  dockerfile?: string;
  lockfile?: string;
}

interface VmConfig {
  cpus?: number;
  memoryGiB?: number;
  diskGiB?: number;
}

export interface VolumeEntry {
  target: string;
  source: string;
}

interface MountsConfig {
  volumes: Array<string | VolumeEntry>;
}

interface ResourcesConfig {
  pids: number;
  openFiles?: number;
  shmMiB?: number;
}

interface EnvConfig {
  set: Record<string, string>;
}

export interface WriteBackConfig {
  enabled: boolean;
  add: Record<string, Record<string, UserValueSpec>>;
}

interface ServiceVolume {
  name: string;
  target: string;
}

interface ServiceReady {
  command: string[];
  timeoutSeconds?: number;
}

export interface ServiceEntry {
  name: string;
  command: string[];
  volumes?: ServiceVolume[];
  ready?: ServiceReady;
  memoryGiB?: number;
  ports?: number[];
}

interface UpdateConfig {
  check?: string[];
  command?: string[];
}

export interface SandboxConfig {
  image: ImageConfig;
  credentials: { rules: UserCredentialRule[] };
  egress: EgressConfig;
  tls: { extraCa: ExtraCa[] };
  workspaceRoot?: string;
  mounts: MountsConfig;
  env: EnvConfig;
  resources: ResourcesConfig;
  vm: VmConfig;
  writeBack: WriteBackConfig;
  agentFiles: string[];
  setup: string[][];
  services: ServiceEntry[];
  update: UpdateConfig;
  daily: string[][];
}

export interface UserConfig {
  image?: Partial<ImageConfig>;
  credentials?: { rules?: UserCredentialRule[] };
  egress?: Partial<EgressConfig>;
  tls?: Partial<SandboxConfig["tls"]>;
  workspaceRoot?: string;
  mounts?: Partial<SandboxConfig["mounts"]>;
  env?: Partial<SandboxConfig["env"]>;
  resources?: Partial<ResourcesConfig>;
  vm?: Partial<VmConfig>;
  writeBack?: Partial<WriteBackConfig>;
  agentFiles?: string[];
  setup?: string[][];
  services?: ServiceEntry[];
  update?: UpdateConfig;
  daily?: string[][];
}

export interface EffectiveConfig {
  config: SandboxConfig;
  configured: string[];
}
