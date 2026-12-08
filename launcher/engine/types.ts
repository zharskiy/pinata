import type { TarContents } from "../shared/index.ts";

export interface MountSpec {
  source: string;
  target: string;
  readOnly: boolean;
  kind: "bind" | "volume";
}

export type NetworkRef =
  | { kind: "none" }
  | { kind: "internal"; name: string; alias?: string }
  | { kind: "container"; id: string };

export interface TmpfsMount {
  path: string;
  mode: string;
  exec?: boolean;
}

interface ContainerResources {
  memoryGiB?: number;
  pids: number;
  openFiles?: number;
  shmMiB?: number;
}

export interface ContainerSpec {
  name: string;
  image: string;
  labels: Record<string, string>;
  mounts: MountSpec[];
  network: NetworkRef;
  env: Record<string, string>;
  workdir?: string;
  readOnlyRoot: boolean;
  tmpfs: TmpfsMount[];
  init: boolean;
  resources: ContainerResources;
  user?: string;
  entrypoint?: string[];
  command?: string[];
  capabilities: string[];
  autoRemove: boolean;
}

export interface TerminalSize {
  columns: number;
  rows: number;
}

export interface ExecSpec {
  containerId: string;
  command: string[];
  env: Record<string, string>;
  workdir: string;
  user?: string;
}

export type ContainerState = "running" | "stopped" | "created" | "unknown";

export interface ContainerInspect {
  id: string;
  labels: Record<string, string>;
  state: ContainerState;
  exitCode?: number;
}

export interface ContainerSummary {
  id: string;
  name: string;
  labels: Record<string, string>;
  state: ContainerState;
  image: string;
}

export interface VolumeSummary {
  name: string;
}

export interface VolumeUsage {
  name: string;
  install?: string;
  identity?: string;
  inUse: boolean;
  sizeBytes?: number;
}

export interface ExecIo {
  stdin?: NodeJS.ReadableStream;
  stdout: NodeJS.WritableStream;
  stderr: NodeJS.WritableStream;
  tty: boolean;
  size?: TerminalSize;
  onResize?: (listener: (size: TerminalSize) => void) => () => void;
  signal?: AbortSignal;
}

export interface Detection {
  available: boolean;
  reason?: string;
}

export interface ImageInfo {
  id: string;
  digest: string;
}

export interface ImageSummary {
  id: string;
  tags: string[];
  labels: Record<string, string>;
  inUse: boolean;
  created: number;
}

export interface ImageNode {
  id: string;
  parent?: string;
  named: boolean;
  inUse: boolean;
  created: number;
}

export interface RelayRequest {
  hostPort: number;
  imageId: string;
  preamble: string;
}

export interface BuildOptions {
  args?: Record<string, string>;
  progress?: (step: string) => void;
  labels?: Record<string, string>;
  signal?: AbortSignal;
  pull?: boolean;
}

export interface Engine {
  hostAlias: string;
  detect(): Promise<Detection>;
  pullImage(reference: string): Promise<ImageInfo>;
  resolveImage(reference: string): Promise<ImageInfo | undefined>;
  buildImage(context: TarContents, tag: string, options?: BuildOptions): Promise<ImageInfo>;
  listImages(): Promise<ImageSummary[]>;
  removeImage(reference: string): Promise<boolean>;
  listImageTree(): Promise<ImageNode[]>;
  removeUntaggedImage(id: string): Promise<boolean>;
  findContainers(labels: Record<string, string>): Promise<ContainerSummary[]>;
  listOtherInstallSessions(): Promise<ContainerSummary[]>;
  createContainer(spec: ContainerSpec): Promise<{ id: string }>;
  startContainer(id: string): Promise<void>;
  stopContainer(id: string, timeoutSeconds?: number): Promise<void>;
  removeContainer(id: string): Promise<void>;
  inspectContainer(id: string): Promise<ContainerInspect | undefined>;
  containerLogs(id: string, lines: number): Promise<string>;
  exec(spec: ExecSpec, io: ExecIo): Promise<number>;
  ensureVolume(name: string, identity?: string): Promise<void>;
  listVolumes(): Promise<VolumeSummary[]>;
  removeVolume(name: string): Promise<void>;
  volumeUsage(): Promise<VolumeUsage[]>;
  prepareRelay(request: RelayRequest): Promise<string>;
  prepareNetwork(): Promise<string>;
  removeNetwork(): Promise<boolean>;
  status(): Promise<Record<string, string>>;
}
