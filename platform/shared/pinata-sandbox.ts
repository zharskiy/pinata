import { isAbsolute } from "node:path";

export type PinataSandbox = { sessionDir?: string; launchId?: string };

const LAUNCH_ID = /^[\w-]+$/;

export const pinataSandbox = (env: NodeJS.ProcessEnv = process.env): PinataSandbox | undefined => {
  if (env.PINATA !== "1") {
    return undefined;
  }

  const sessionDir = env.PI_CODING_AGENT_SESSION_DIR;
  const launchId = env.PINATA_LAUNCH_ID;

  return {
    sessionDir: sessionDir && isAbsolute(sessionDir) ? sessionDir : undefined,
    launchId: launchId && LAUNCH_ID.test(launchId) ? launchId : undefined,
  };
};
