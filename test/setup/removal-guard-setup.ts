import fs from "node:fs";
import promises from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { guardRecursiveRemovals } from "./removal-guard.ts";

guardRecursiveRemovals(fs, promises);

syncBuiltinESMExports();
