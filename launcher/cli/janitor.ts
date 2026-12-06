import { writeLines } from "./core/deps.ts";
import { sweepAfterDeadLaunchers } from "./core/sweep.ts";
import { realDeps } from "./real-deps.ts";

const JANITOR_LIMIT_MS = 3 * 60 * 1000;

const sweepForDeadLaunchers = async () => {
  setTimeout(() => process.exit(1), JANITOR_LIMIT_MS).unref();

  const deps = realDeps();
  const lines = await sweepAfterDeadLaunchers(deps, deps.backend());
  const stamp = new Date().toISOString();

  writeLines(
    deps.stdout,
    lines.map((line) => `${stamp} pinata-janitor: ${line}`),
  );

  process.exit(0);
};

await sweepForDeadLaunchers();
