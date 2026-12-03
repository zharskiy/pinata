import {
  readSettingsFile,
  type SettingsLocation,
  type SettingsSchema,
  saveUserSettings,
  settingsPath,
} from "../../../platform/shared/index.ts";

type Location = Pick<SettingsLocation, "agentDir" | "cwd">;

type SeenSettings = { changelogSeen: string };

const SETTINGS_FILE = "pi-update-notice.json";

const schema: SettingsSchema<SeenSettings> = {
  changelogSeen: { type: "pattern", pattern: /^/, of: "a string" },
};

export const readSeen = (location: Location) =>
  readSettingsFile(schema, settingsPath(location, "user", SETTINGS_FILE)).patch.changelogSeen;

export const saveSeen = (location: Location, id: string) =>
  saveUserSettings(location, SETTINGS_FILE, { changelogSeen: id });
