import fs from "node:fs";
import promises from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { guardWorkingCopy } from "./removal-guard.ts";

guardWorkingCopy(fs, promises);

syncBuiltinESMExports();
