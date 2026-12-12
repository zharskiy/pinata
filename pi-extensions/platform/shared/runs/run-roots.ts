const KEY = Symbol.for("pinata.sessionless-run-roots");

const roots = () => {
  const store = globalThis as Record<symbol, Set<string> | undefined>;

  store[KEY] ??= new Set();

  return store[KEY];
};

export const announceSessionlessRuns = (root: string) => {
  roots().add(root);
};

export const sessionlessRunRoots = () => Array.from(roots());
