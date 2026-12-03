import { errorMessage } from "../../../helpers/index.ts";
import {
  readText,
  type SettingsLocation,
  settingsPath,
  writeSettingsFile,
} from "../../../platform/shared/index.ts";

type Location = Pick<SettingsLocation, "agentDir" | "cwd">;

const SETTINGS_FILE = "pi-update-notice.json";

const SEEN_KEY = "changelogSeen";

export const readSeen = (location: Location) => {
  try {
    const seen = JSON.parse(readText(settingsPath(location, "user", SETTINGS_FILE)) ?? "{}")[SEEN_KEY];

    return typeof seen === "string" ? seen : undefined;
  } catch {
    return undefined;
  }
};

export const saveSeen = (location: Location, id: string): string | undefined => {
  try {
    writeSettingsFile(location, "user", SETTINGS_FILE, `${JSON.stringify({ [SEEN_KEY]: id }, null, 2)}\n`);
    return undefined;
  } catch (error) {
    return `cannot save ${settingsPath(location, "user", SETTINGS_FILE)}: ${errorMessage(error)}`;
  }
};
