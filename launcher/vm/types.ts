export interface VmPath {
  path: string;
  writable: boolean;
}

export interface VmShare {
  location: string;
  writable: boolean;
  mountPoint?: string;
}

export interface VmCoverage {
  shares: VmShare[];
  missing: string[];
}

export interface VmSpec {
  cpus: number;
  memoryGiB: number;
  diskGiB: number;
}

export type VmTarget = Partial<VmSpec>;

export type VmSize = Omit<VmSpec, "diskGiB"> & Pick<VmTarget, "diskGiB">;

export interface VmDesired {
  size: VmSpec;
  shares: VmShare[];
}

export type VmInspect =
  | { state: "absent" }
  | { state: "stopped" | "running"; size: VmSpec; shares: VmShare[] | "unreadable" };

export type VmApplied = "created" | "restarted" | "unchanged" | "stopped" | { deferred: number };

export type VmPhase = "creating" | "stopping" | "starting" | "waiting";

export interface VmBusy {
  count: number;
  others: string[];
}

export interface VmApplyOptions {
  busy: () => Promise<VmBusy>;
  progress: (phase: VmPhase) => void;
  beforeCreate?: () => Promise<void>;
}

type VmStop = "absent" | "already stopped" | "stopped";

export type VmReport = (notice: string) => void;

export interface VmShareOptions {
  busy: () => Promise<VmBusy>;
  report: VmReport;
}

export interface VmReconcile {
  size: VmTarget;
  shares: VmShare[];
  needs: VmPath[];
}

export interface VmWatch {
  stop(): Promise<void>;
}

type VmOpenFiles = number | "timed out";

export type VmFileCache =
  | { state: "no-vm"; looked: string[] }
  | { state: "lookup-failed"; looked: string[] }
  | { state: "no-limit"; count: VmOpenFiles }
  | { state: "counted"; count: VmOpenFiles; limit: number; maxFiles: number };

export interface Vm {
  watchFileCache?(): VmWatch;
  readFileCache?(): Promise<VmFileCache>;
  ensureFileCacheRelease?(release: boolean): Promise<boolean>;
  ensureRunning(report: VmReport, shares: VmShare[], size?: VmTarget): Promise<void>;
  coverage(paths: VmPath[]): Promise<VmCoverage | "unreadable" | undefined>;
  reconcile(wanted: VmReconcile, options: VmShareOptions): Promise<void>;
  ensureTrust(pemPath: string, options: VmShareOptions): Promise<void>;
  inspect(): Promise<VmInspect>;
  apply(desired: VmDesired, options: VmApplyOptions): Promise<VmApplied>;
  size(): Promise<VmSize | undefined>;
  stop(options: Pick<VmShareOptions, "busy">): Promise<VmStop>;
}
