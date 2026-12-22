import { BUILT_IN_WRITE_BACK, type WriteBackTable, writeBackTableOf } from "../../config/index.ts";
import { openContext } from "../core/context.ts";
import { type CliDeps, pathsOf, writeLine } from "../core/deps.ts";
import { stepsOf, tilde } from "../core/steps.ts";

const writeBackText = (file: string, keys: string[]) =>
  `${file}: ${(Object.hasOwn(BUILT_IN_WRITE_BACK, file) ? keys : keys.map((key) => `${key} (from the config)`)).join(", ")}`;

const writeBackRows = (table: WriteBackTable): Array<[string, string]> => {
  const files = Object.entries(table).map(([file, keys]) => writeBackText(file, Object.keys(keys)));

  return files.length === 0
    ? [["Written back", "nothing"]]
    : files.map((text, index) => [index === 0 ? "Written back" : "", text]);
};

const configuredText = (deps: CliDeps, configured: string[]) => {
  if (configured.length === 0) {
    return "Every key has its default value.";
  }

  return `${tilde(deps, pathsOf(deps).userConfigFile)} sets ${configured.join(", ")}; every other key has its default value.`;
};

export const configCommand = async (deps: CliDeps) => {
  const { effective } = (await openContext(deps, "host")).context;
  const writeBack = writeBackTableOf(effective.config.writeBack);

  writeLine(deps.stdout, JSON.stringify(effective.config, null, 2));

  writeLine(deps.stdout, "");

  stepsOf(deps).close(configuredText(deps, effective.configured), writeBackRows(writeBack));

  return 0;
};
