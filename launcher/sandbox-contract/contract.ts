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
