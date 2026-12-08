import { tmpdir } from "node:os";
import { sweepStaleTempDirs } from "./stale-temp-dirs.ts";

export default () => sweepStaleTempDirs(tmpdir());
