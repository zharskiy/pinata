const SANDBOX_VARIABLE = "PINATA";
const SANDBOX_VALUE = "1";
const LAUNCH_ID_VARIABLE = "PINATA_LAUNCH_ID";
const SESSION_NOTICE_VARIABLE = "PINATA_SESSION_NOTICE";

export const NOTICE_STATUSES = ["current", "available", "required"] as const;

type NoticeStatus = (typeof NOTICE_STATUSES)[number];

export interface SessionNotice {
  status: NoticeStatus;
  message?: string;
  changelog?: { id: string; markdown: string; title?: string };
}

export const CONTAINER_SETTINGS = {
  [SANDBOX_VARIABLE]: SANDBOX_VALUE,
  PI_PRUNE_SIDE: "sandbox",
  PI_SUBAGENTS_USER_SCOPE: "read-only",
  PI_MCP_IMPORT_USER_SCOPE: "read-only",
} as const;

export const launchSettings = (launchId: string) => ({
  [LAUNCH_ID_VARIABLE]: launchId,
  PI_PRUNE_LAUNCH: launchId,
});

export const noticeSettings = (notice: string) => ({
  [SESSION_NOTICE_VARIABLE]: notice,
  PI_UPDATE_NOTICE_JSON: notice,
});

export const SANDBOX_SETTING_NAMES: readonly string[] = [
  ...Object.keys(CONTAINER_SETTINGS),
  ...Object.keys(launchSettings("")),
  ...Object.keys(noticeSettings("")),
];
