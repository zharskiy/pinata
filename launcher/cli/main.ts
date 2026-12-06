import { basename } from "node:path";
import { onClosedOutput } from "./core/deps.ts";
import { runPinata } from "./pinata/run.ts";
import { realDeps } from "./real-deps.ts";
import { exitCodeOf, run } from "./run.ts";

const flushed = (stream: NodeJS.WritableStream) =>
  new Promise<void>((resolve) => stream.write("", () => resolve()));

const exitWith = async (code: number) => {
  await Promise.all([flushed(process.stdout), flushed(process.stderr)]);

  process.exit(code);
};

onClosedOutput([process.stdout, process.stderr], () => process.emit("SIGTERM"));

const isPinata = basename(process.argv[1] ?? "").startsWith("pinata");

const main = () => {
  const args = process.argv.slice(2);

  return exitCodeOf(process.stderr, () => (isPinata ? runPinata(args, realDeps()) : run(args, realDeps())));
};

await exitWith(await main());
