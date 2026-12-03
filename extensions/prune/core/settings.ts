import { DAYS, DEFAULT_DAYS, SETTINGS_FILE } from "../../../common/session-prune/index.ts";
import { errorMessage } from "../../../helpers/index.ts";
import {
  loadSettingsFiles,
  type SettingsLocation,
  type SettingsSchema,
  settingsPath,
  writeSettingsFile,
} from "../../../platform/shared/index.ts";

export type PruneSettings = { days: number };

export const defaults: PruneSettings = { days: DEFAULT_DAYS };

const schema: SettingsSchema<PruneSettings> = { days: DAYS };

export const settingsSpec = { defaults: () => defaults, schema, file: SETTINGS_FILE, scope: "user" } as const;

export const loadDays = (location: SettingsLocation) =>
  loadSettingsFiles(schema, defaults, SETTINGS_FILE, location, settingsSpec.scope);

export const saveDays = (location: SettingsLocation, days: number): string | undefined => {
  try {
    writeSettingsFile(location, "user", SETTINGS_FILE, `${JSON.stringify({ days }, null, 2)}\n`);
    return undefined;
  } catch (error) {
    return `cannot save ${settingsPath(location, "user", SETTINGS_FILE)}: ${errorMessage(error)}`;
  }
};
