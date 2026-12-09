import { PRUNE_CONTAINER_SETTINGS, pruneLaunchSettings } from "./prune.ts";

export const NOTICE_STATUSES = ["current", "available", "required"] as const;

type NoticeStatus = (typeof NOTICE_STATUSES)[number];

export interface SessionNotice {
  status: NoticeStatus;
  message?: string;
  changelog?: { id: string; markdown: string; title?: string };
}

export const CONTAINER_SETTINGS = { PINATA: "1", ...PRUNE_CONTAINER_SETTINGS } as const;

export const launchSettings = (launchId: string) => ({
  PINATA_LAUNCH_ID: launchId,
  ...pruneLaunchSettings(launchId),
});

export const noticeSettings = (notice: string) => ({ PINATA_SESSION_NOTICE: notice });

export const SANDBOX_SETTING_NAMES: readonly string[] = [
  ...Object.keys(CONTAINER_SETTINGS),
  ...Object.keys(launchSettings("")),
  ...Object.keys(noticeSettings("")),
];

const REFERENCE = /^\$(PINATA[A-Z0-9_]*)$/;

const REFERABLE_NAMES = SANDBOX_SETTING_NAMES.filter((name) => name.startsWith("PINATA"));

const referenceOf = (value: string) => REFERENCE.exec(value)?.[1];

export const referenceProblem = (value: string) => {
  const name = referenceOf(value);

  return name === undefined || REFERABLE_NAMES.includes(name)
    ? undefined
    : `names ${name}, which pinata does not set; use one of ${REFERABLE_NAMES.join(", ")}`;
};

export const fixedSettings = (set: Readonly<Record<string, string>>) =>
  Object.fromEntries(Object.entries(set).filter(([, value]) => referenceOf(value) === undefined));

export const withReferences = (
  set: Readonly<Record<string, string>>,
  settings: Readonly<Record<string, string>>,
): Record<string, string> => ({
  ...Object.fromEntries(
    Object.entries(set).flatMap(([name, value]) => {
      const referenced = referenceOf(value);

      return referenced !== undefined && Object.hasOwn(settings, referenced)
        ? [[name, settings[referenced]]]
        : [];
    }),
  ),
  ...settings,
});
