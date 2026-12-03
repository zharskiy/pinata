import { DOT } from "../../../../platform/shared/index.ts";
import { isTerminal, type TreeRow, treeOrder, withLinks } from "../components/tree.ts";
import { type AgentRecord, callerLink, isClosed } from "../model/agent-record.ts";

type ById = ReadonlyMap<string, AgentRecord>;

type ListSection = { title: string; rows: TreeRow[] };

type Lookup<T> = (record: AgentRecord) => T;

const memoised = <T>(compute: (record: AgentRecord, self: Lookup<T>) => T): Lookup<T> => {
  const memo = new Map<string, T>();

  const self: Lookup<T> = (record) => {
    if (memo.has(record.id)) {
      return memo.get(record.id) as T;
    }

    const found = compute(record, self);

    memo.set(record.id, found);

    return found;
  };

  return self;
};

const indexOf = (records: AgentRecord[]) => new Map(records.map((record) => [record.id, record]));

const forestOf = (records: AgentRecord[]) => {
  const byId: ById = indexOf(records);
  const terminals = records.filter((record) => isTerminal(record, byId));

  const callerOf = memoised((record) => callerLink(byId, record));

  const isListRoot = (record: AgentRecord): boolean => {
    const caller = callerOf(record);

    return !caller || (!isClosed(record.state) && isClosed(caller.state));
  };

  const rootOf = memoised<AgentRecord>((record, self) => {
    const caller = callerOf(record);

    return !caller || isListRoot(record) ? record : self(caller);
  });

  return { byId, terminals, callerOf, isListRoot, rootOf };
};

const newestFirst = (a: AgentRecord, b: AgentRecord) => (b.endedAt ?? 0) - (a.endedAt ?? 0);

export const MAX_CLOSED_ROOTS = 200;

export const visibleRecords = (records: AgentRecord[], cleared: ReadonlySet<string>): AgentRecord[] => {
  const { byId, terminals, callerOf, isListRoot, rootOf } = forestOf(records);
  const hidden = (record: AgentRecord) => isClosed(record.state) && cleared.has(record.id);

  const keptRoots = new Set(
    terminals
      .filter((record) => isClosed(record.state) && !hidden(record) && isListRoot(record))
      .sort(newestFirst)
      .slice(0, MAX_CLOSED_ROOTS)
      .map((record) => record.id),
  );

  const listedAlone = (record: AgentRecord) => {
    if (!isClosed(record.state)) {
      return true;
    }

    const root = rootOf(record);

    return !isClosed(root.state) || keptRoots.has(root.id);
  };

  const listed = new Set<string>();

  const keep = (record: AgentRecord) => {
    if (listed.has(record.id) || hidden(record)) {
      return;
    }

    listed.add(record.id);

    const caller = isListRoot(record) ? undefined : callerOf(record);

    if (caller) {
      keep(caller);
    }
  };

  terminals.filter((record) => !hidden(record) && listedAlone(record)).forEach(keep);

  return withLinks(
    terminals.filter((record) => listed.has(record.id)),
    byId,
  );
};

export const listedTerminals = (visible: AgentRecord[]): AgentRecord[] => {
  const byId = indexOf(visible);

  return visible.filter((record) => isTerminal(record, byId));
};

const listCounts = (visible: AgentRecord[]): { running: number; finished: number } => {
  const { terminals, rootOf } = forestOf(visible);

  return {
    running: terminals.filter((record) => !isClosed(record.state)).length,
    finished: terminals.filter((record) => isClosed(rootOf(record).state)).length,
  };
};

const countsText = (running: number, finished: number): string =>
  [running > 0 ? `${running} running` : undefined, finished > 0 ? `${finished} finished` : undefined]
    .filter((part) => part !== undefined)
    .join(DOT);

export const listSections = (visible: AgentRecord[]): ListSection[] => {
  const { byId, terminals, isListRoot, rootOf } = forestOf(visible);
  const running = terminals.filter((record) => !isClosed(rootOf(record).state));
  const finished = terminals.filter((record) => isClosed(rootOf(record).state));
  const subtrees = new Map<string, AgentRecord[]>();

  finished.forEach((record) => {
    const id = rootOf(record).id;
    const subtree = subtrees.get(id) ?? [];

    subtree.push(record);
    subtrees.set(id, subtree);
  });

  const completedRoots = terminals
    .filter((record) => isListRoot(record) && isClosed(record.state))
    .sort(newestFirst);

  const completed = completedRoots.flatMap((root) =>
    treeOrder(withLinks(subtrees.get(root.id) ?? [], byId), (record) => record.id === root.id),
  );

  const sections: ListSection[] = [
    { title: "Running", rows: treeOrder(withLinks(running, byId), isListRoot) },
    { title: `Finished (${finished.length})`, rows: completed },
  ];

  return sections.filter((section) => section.rows.length > 0);
};

export const subtitle = (visible: AgentRecord[]): string => {
  const { running, finished } = listCounts(visible);
  const text = countsText(running, finished);

  return text && DOT + text;
};

export const clearTargets = (id: string, visible: AgentRecord[]): string[] => {
  const { terminals, callerOf, isListRoot } = forestOf(visible);
  const target = terminals.find((record) => record.id === id);

  if (!target || !isClosed(target.state)) {
    return [];
  }

  const memo = new Map<string, boolean>();

  const below = (record: AgentRecord): boolean => {
    const known = memo.get(record.id);

    if (known !== undefined) {
      return known;
    }

    const caller = isListRoot(record) ? undefined : callerOf(record);
    const found = caller !== undefined && (caller.id === id || below(caller));

    memo.set(record.id, found);

    return found;
  };

  return [
    id,
    ...terminals
      .filter((record) => record.id !== id && isClosed(record.state) && below(record))
      .map((r) => r.id),
  ];
};
