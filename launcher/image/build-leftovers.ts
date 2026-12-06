import { rm } from "node:fs/promises";
import { join } from "node:path";
import { stateLayout, withFileLockIfFree } from "../shared/index.ts";

/** @deprecated Remove after 2027-06-05: the build-context folders under `<state>/build/` that releases before the in-memory context left after an interrupted build. */
export const removeBuildLeftovers = (stateDir: string) =>
  withFileLockIfFree(stateLayout(stateDir).buildLock, () =>
    rm(join(stateDir, "build"), { recursive: true, force: true }),
  );
