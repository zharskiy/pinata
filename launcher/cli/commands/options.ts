import { LauncherError } from "../../shared/index.ts";
import { usageOf } from "./help.ts";

export const END_OF_OPTIONS = "--";

const splitAtEndOfOptions = (args: string[], known: string[]) => {
  const end = args.indexOf(END_OF_OPTIONS);

  return known.includes(END_OF_OPTIONS) && end !== -1
    ? { options: args.slice(0, end), operands: args.slice(end + 1) }
    : { options: args, operands: [] };
};

export const assertOptions = (command: string, args: string[], known: string[]) => {
  const { options, operands } = splitAtEndOfOptions(args, known);
  const unknown = [...options.filter((arg) => !known.includes(arg)), ...operands][0];

  if (unknown !== undefined) {
    throw new LauncherError(`unknown ${command} option "${unknown}"`, usageOf(command));
  }
};
