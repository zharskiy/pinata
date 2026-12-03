import { isAbsolute } from "node:path";

export const SANDBOX_VARIABLE = "PINATA";
export const SANDBOX_VALUE = "1";
export const LAUNCH_ID_VARIABLE = "PINATA_LAUNCH_ID";
export const SESSION_NOTICE_VARIABLE = "PINATA_SESSION_NOTICE";
export const CHANGELOG_SEEN = { file: "pi-update-notice.json", key: "changelogSeen" } as const;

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

export type PinataSandbox = { sessionDir?: string; launchId?: string };

const LAUNCH_ID = /^[\w-]+$/;

export const pinataSandbox = (env: NodeJS.ProcessEnv = process.env): PinataSandbox | undefined => {
  if (env[SANDBOX_VARIABLE] !== SANDBOX_VALUE) {
    return undefined;
  }

  const sessionDir = env.PI_CODING_AGENT_SESSION_DIR;
  const launchId = env[LAUNCH_ID_VARIABLE];

  return {
    sessionDir: sessionDir && isAbsolute(sessionDir) ? sessionDir : undefined,
    launchId: launchId && LAUNCH_ID.test(launchId) ? launchId : undefined,
  };
};
