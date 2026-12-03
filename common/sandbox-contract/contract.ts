import { isAbsolute } from "node:path";

export const SANDBOX_VARIABLE = "PINATA";
export const SANDBOX_VALUE = "1";
export const LAUNCH_ID_VARIABLE = "PINATA_LAUNCH_ID";
export const SESSION_NOTICE_VARIABLE = "PINATA_SESSION_NOTICE";
export const CHANGELOG_SEEN = { file: "pi-update-notice.json", key: "changelogSeen" } as const;

export interface SessionNotice {
  status: string;
  message?: string;
  changelog?: { id: string; markdown: string; title?: string };
}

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
