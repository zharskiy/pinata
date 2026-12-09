export const NOTICE_STATUSES = ["current", "available", "required"] as const;

type NoticeStatus = (typeof NOTICE_STATUSES)[number];

export interface SessionNotice {
  status: NoticeStatus;
  message?: string;
  changelog?: { id: string; markdown: string; title?: string };
}

export const CONTAINER_SETTINGS = {
  PINATA: "1",
  PI_PRUNE_SIDE: "sandbox",
  PI_SUBAGENTS_USER_SCOPE: "read-only",
  PI_MCP_IMPORT_USER_SCOPE: "read-only",
} as const;

export const launchSettings = (launchId: string) => ({
  PINATA_LAUNCH_ID: launchId,
  PI_PRUNE_LAUNCH: launchId,
});

export const noticeSettings = (notice: string) => ({
  PINATA_SESSION_NOTICE: notice,
  PI_UPDATE_NOTICE_JSON: notice,
});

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
