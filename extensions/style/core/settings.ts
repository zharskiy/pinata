import {
  readSettingsFiles,
  type SettingsLocation,
  type SettingsSchema,
  saveUserSettings,
} from "../../../platform/shared/index.ts";

type StyleSettings = { style: string };

export const NAMESPACE = "pi-style";

export const SETTINGS_FILE = `${NAMESPACE}.json`;

export const styleSchema = (names: readonly string[]): SettingsSchema<StyleSettings> => ({
  style: { type: "choice", values: names },
});

export const readStyleSettings = (names: readonly string[], location: SettingsLocation) => {
  const { user, project, errors } = readSettingsFiles(styleSchema(names), SETTINGS_FILE, location);

  return { user: user.style, project: project.style, errors };
};

export const saveStyle = (location: SettingsLocation, style: string) =>
  saveUserSettings(location, SETTINGS_FILE, { style });
