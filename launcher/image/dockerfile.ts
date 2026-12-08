import { readFile } from "node:fs/promises";
import { errorMessage } from "../../shared/helpers/index.ts";
import { expandHome, LauncherError } from "../shared/index.ts";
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

export const withUserSteps = (dockerfile: { path: string; text: string }, custom: string | undefined) => {
  const parts = dockerfile.text.split(USER_STEPS);

  if (parts.length !== 2) {
    throw new LauncherError(
      `image: ${dockerfile.path} does not have the line "${USER_STEPS.trimEnd()}" followed by a blank line exactly once`,
      "reinstall pinata",
    );
  }

  return parts.join(custom === undefined ? "" : `${custom}\n\n`);
};

export const sandboxDockerfile = async (path: string | undefined, home: string | undefined) => {
  const custom = await userDockerfile(path, home);
  const staticPath = imageAsset("Dockerfile");
  const text = await readFile(staticPath, "utf8");

  return withUserSteps({ path: staticPath, text }, custom);
};
