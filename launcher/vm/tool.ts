import { join } from "node:path";

export const ENGINE_PROFILE = "pinata";

const NAME = "colima";

const MINIMUM = "0.9.0";

const dataDir = (home: string) => join(home, ".colima");

export const VM_TOOL = {
  name: NAME,
  dataDir,
  install: {
    command: ["brew", "install", NAME],
    task: { pending: `Installing ${NAME}`, done: `Installed ${NAME}`, failed: `Could not install ${NAME}` },
  },
  version: {
    args: ["version"],
    of: (text: string) => /colima version v?([0-9.]+)/.exec(text)?.[1],
    minimum: MINIMUM,
    tooOld: (version: string) => `${NAME} ${version} is older than ${MINIMUM}, run brew upgrade ${NAME}`,
  },
  remove: (home: string) => ({
    command: [NAME, "delete", "--profile", ENGINE_PROFILE, "--force", "--data"],
    env: { COLIMA_HOME: dataDir(home) },
  }),
};

const CLIENT = "docker";

const CLIENT_INSTALL = ["brew", "install", "--formula", CLIENT];

export const VM_TOOL_CLIENT = {
  name: CLIENT,
  probe: { file: CLIENT, args: ["--version"] },
  install: {
    command: CLIENT_INSTALL,
    task: {
      pending: `Installing the ${CLIENT} CLI for ${NAME}`,
      done: `Installed the ${CLIENT} CLI for ${NAME}`,
      failed: `Could not install the ${CLIENT} CLI for ${NAME}`,
    },
  },
  missing: (stderr: string) => stderr.includes(`dependency check failed for ${CLIENT}`),
  hint: `${NAME} needs the ${CLIENT} CLI: run pinata install, or ${CLIENT_INSTALL.join(" ")}`,
};

export const VM_SHARE_RULES = {
  syntax: /[,:]/,
  syntaxRefusal: `holds "," or ":", which ${NAME}'s --mount cannot take`,
  nested: `${NAME} refuses nested shares`,
  unsharedName: (shown: string) =>
    `${shown} has a "," or ":" in its name, which the VM cannot share. Rename it or choose another folder.`,
};

export const VM_TEXT = {
  noAnswer: (seconds: number) => `${NAME} did not answer within ${seconds} seconds`,
  cannotShrink: `${NAME} cannot shrink a disk`,
  sizeUnknown: `${NAME} did not report the size of profile ${ENGINE_PROFILE}`,
  sharesNotWritten: `${NAME} has not written the shares of profile ${ENGINE_PROFILE} yet`,
  sharesUnreadable: {
    reason: `${NAME}'s lima.yaml of profile ${ENGINE_PROFILE} could not be read, so the shares of the sandbox VM are unknown`,
    hint: `check that ${NAME} can start the profile, then run pi once while no other pi session runs`,
  },
  createDuration: `this takes a minute or two, longer the first time while ${NAME} downloads the VM's system image`,
  inVm: (command: string[]) => `${NAME} ssh --profile ${ENGINE_PROFILE} -- ${command.join(" ")}`,
};
