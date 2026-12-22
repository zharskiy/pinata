import type {
  AnyToolSpec,
  ContextSnapshot,
  CustomMessage,
  RoutedMessage,
} from "../../../../platform/pi-adapter/index.ts";
import { AGENT_SCOPE_ALL, type AgentFrontmatter, type Grant } from "./agent-schema.ts";

export const MAIN_CALLER = "main";

/** `/agents suggest`: starts agents like the main session but has no outbox, so nothing it starts wakes anyone. */
export const SETUP_CALLER = "agents-setup";

export const isTopCaller = (callerId: string) => callerId === MAIN_CALLER || callerId === SETUP_CALLER;

export type AgentState = "queued" | "running" | "grace" | "done" | "failed" | "stopped" | "handoff";

export const isClosed = (state: AgentState) => state !== "queued" && state !== "running" && state !== "grace";

export type ChainKey = "predecessorId" | "successorId";

type ChainLookup = Pick<AgentRegistry, "get">;

const chainWalk = (registry: ChainLookup, record: AgentRecord, key: ChainKey): AgentRecord[] => {
  const walked = [record];
  const seen = new Set([record.id]);

  const step = (current: AgentRecord) => {
    const linkedId = current[key];
    const linked = linkedId ? registry.get(linkedId) : undefined;

    if (!linked || seen.has(linked.id)) {
      return;
    }

    walked.push(linked);
    seen.add(linked.id);

    step(linked);
  };

  step(record);

  return walked;
};

export const chainTerminal = (registry: ChainLookup, record: AgentRecord): AgentRecord =>
  chainWalk(registry, record, "successorId").at(-1) ?? record;

export const chainStart = (registry: ChainLookup, record: AgentRecord): AgentRecord =>
  chainWalk(registry, record, "predecessorId").at(-1) ?? record;

export const chainLinks = (registry: ChainLookup, record: AgentRecord): AgentRecord[] =>
  chainWalk(registry, record, "predecessorId").reverse();

export const callerLink = (registry: ChainLookup, record: AgentRecord): AgentRecord | undefined => {
  const callerId = chainStart(registry, record).callerId;
  const caller = callerId === MAIN_CALLER ? undefined : registry.get(callerId);

  return caller && chainTerminal(registry, caller);
};

export const rootCallerId = (registry: ChainLookup, record: AgentRecord): string => {
  const seen = new Set<string>();

  const climb = (current: AgentRecord): string => {
    const caller = callerLink(registry, current);

    if (!caller || seen.has(caller.id)) {
      return chainStart(registry, current).callerId;
    }

    seen.add(caller.id);

    return climb(caller);
  };

  return climb(record);
};

export const chainText = (names: string[]) => `${names.join(" → ")} (${names.length} sessions)`;

export const handoffText = (record: Pick<AgentRecord, "handoffPath" | "error">) =>
  `${record.handoffPath}${record.error ? ` (invalid: ${record.error})` : ""}`;

export type AgentRecord = {
  id: string;
  agent: string;
  description: string;
  callerId: string;
  depth: number;
  batchId: string;
  chainIndex: number;
  predecessorId?: string;
  successorId?: string;
  activity?: string;
  state: AgentState;
  createdAt: number;
  startedAt?: number;
  endedAt?: number;
  turns: number;
  toolCalls: number;
  tokens: number;
  cost: number;
  context?: ContextSnapshot;
  lastText: string;
  resultText?: string;
  statusLine?: boolean;
  resultPath?: string;
  handoffPath: string;
  error?: string;
  dir: string;
  sessionFile?: string;
  model?: string;
  skills?: string[];
  contextLimit: number;
  handoffRequested: boolean;
  graceEndsAt?: number;
};

export type AgentSource = "builtin" | "user" | "project";

export const allowlist = (grant: Grant): string[] | undefined =>
  grant === AGENT_SCOPE_ALL ? undefined : grant;

export const isNone = (grant: Grant) => grant !== AGENT_SCOPE_ALL && grant.length === 0;

export const isLead = (definition: Pick<AgentDefinition, "subagents">) => !isNone(definition.subagents);

export const grantText = (grant: Grant) => (grant === AGENT_SCOPE_ALL ? AGENT_SCOPE_ALL : grant.join(", "));

export const grantOrNone = (grant: Grant) => grantText(grant) || "none";

export const sameGrant = (left: Grant, right: Grant) =>
  left === AGENT_SCOPE_ALL || right === AGENT_SCOPE_ALL
    ? left === right
    : left.length === right.length && left.every((name, index) => right[index] === name);

export const subagentNames = (definition: Pick<AgentDefinition, "name" | "subagents">, names: string[]) =>
  definition.subagents === AGENT_SCOPE_ALL
    ? names.filter((name) => name !== definition.name)
    : definition.subagents;

export type AgentInternals = {
  thinking?: string;
  prompt: string;
  source: AgentSource;
  path: string;
};

export type AgentDefinition = AgentFrontmatter & AgentInternals;

export type DefinitionError = { path: string; message: string };

export type NewAgent = {
  agent: string;
  description: string;
  callerId: string;
  depth: number;
  batchId: string;
  dir: string;
  contextLimit: number;
  model?: string;
  skills?: string[];
  chainIndex?: number;
  predecessorId?: string;
};

export type AgentRegistry = {
  create(input: NewAgent): AgentRecord;
  restore(records: AgentRecord[]): void;
  get(id: string): AgentRecord | undefined;
  list(): AgentRecord[];
  batch(batchId: string): AgentRecord[];
  update(id: string, patch: Partial<AgentRecord>): void;
  close(id: string, patch: Partial<AgentRecord> & { state: AgentState }): AgentRecord;
};

export type AgentDefinitions = {
  get(name: string): AgentDefinition | undefined;
  list(): AgentDefinition[];
  promptAppend(definition: AgentDefinition): string[];
  knowledge(): string | undefined;
  reload(): void;
};

export const grantedSubagents = (definitions: Pick<AgentDefinitions, "get" | "list">, agent: string) => {
  const definition = definitions.get(agent);
  const names = definitions.list().map((known) => known.name);

  return definition ? subagentNames(definition, names) : [];
};

export const canNest = (depth: number, maxDepth: number) => depth < maxDepth;

export type AgentMessage = RoutedMessage | CustomMessage;

export type RouteResult =
  | { ok: true; delivery: "steer" | "followUp" | "held" }
  | { ok: false; error: string };

export type BatchItem = {
  agent: string;
  task: string;
  files?: string[];
  description?: string;
  model?: string;
  skills?: string[];
  /** Custom tools added to the agent's own, kept by its handoff successors. */
  tools?: AnyToolSpec[];
};

type BatchOptions = { callerId: string };

type StartedBatch = { batchId: string; records: AgentRecord[] };

export type AgentRunner = {
  startBatch(items: BatchItem[], options: BatchOptions): StartedBatch;
  stop(id: string): Promise<boolean>;
  route(id: string, message: AgentMessage): Promise<RouteResult>;
  abort(id: string, reason: string): Promise<void>;
};

type AgentStatusService = {
  toolFor(callerId: string): AnyToolSpec;
};

type FetchToolService = {
  tool(): AnyToolSpec;
};

type AgentViewService = {
  open(id: string): Promise<void>;
};

export const SETUP_WORDS = ["setup", "suggest", "reset-models", "reset-skills"] as const;

export type SetupWord = (typeof SETUP_WORDS)[number];

type AgentSetupService = {
  run: Record<SetupWord, () => Promise<void>>;
};

export type ServiceMap = {
  registry: AgentRegistry;
  agentView: AgentViewService;
  agentSetup: AgentSetupService;
  definitions: AgentDefinitions;
  runner: AgentRunner;
  agentStatus: AgentStatusService;
  fetchTool: FetchToolService;
};
