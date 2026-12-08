import { errorMessage } from "../../shared/helpers/index.ts";
import { LauncherError } from "../shared/index.ts";
import { type CliDeps, writeLine } from "./core/deps.ts";
import { NO_SANDBOX } from "./core/host-pi.ts";
import { launch } from "./core/launch.ts";
import { intercept } from "./intercept.ts";

const UNEXPECTED_EXIT = 70;

const route = async (argv: string[], deps: CliDeps) => {
  const intercepted = argv.includes(NO_SANDBOX) ? undefined : await intercept(argv, deps);

  return intercepted ?? launch(argv, deps);
};

const renderFailure = (error: unknown, stderr: NodeJS.WritableStream) => {
  if (error instanceof LauncherError) {
    writeLine(stderr, `pinata: ${error.message}`);

    if (error.hint !== undefined) {
      writeLine(stderr, `  hint: ${error.hint}`);
    }

    return 1;
  }

  writeLine(stderr, `pinata: unexpected error: ${errorMessage(error)}`);

  return UNEXPECTED_EXIT;
};

export const exitCodeOf = async (stderr: NodeJS.WritableStream, work: () => Promise<number> | number) => {
  try {
    return await work();
  } catch (error) {
    return renderFailure(error, stderr);
  }
};

export const run = (argv: string[], deps: CliDeps) => exitCodeOf(deps.stderr, () => route(argv, deps));
