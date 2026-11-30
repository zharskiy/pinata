import { readFile } from "node:fs/promises";
import { errorMessage, expandHome, LauncherError } from "../shared/index.ts";
import { imageAsset } from "./context.ts";

const USER_STEPS = "# image.dockerfile\n\n";

const userDockerfile = async (path: string | undefined, home: string | undefined) => {
  if (path === undefined) {
    return undefined;
  }

  const text = await readFile(expandHome(path, home), "utf8").catch((error: unknown) => {
    throw new LauncherError(`image.dockerfile: cannot read ${path}: ${errorMessage(error)}`);
  });

  return text.trimEnd();
};

export const sandboxDockerfile = async (path: string | undefined, home: string | undefined) => {
  const custom = await userDockerfile(path, home);
  const text = await readFile(imageAsset("Dockerfile"), "utf8");

  return text.replace(USER_STEPS, () => (custom === undefined ? "" : `${custom}\n\n`));
};
