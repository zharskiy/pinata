import { text } from "node:stream/consumers";
import { parseArgs } from "node:util";
import { isDailyInput, runDaily } from "./daily-run.ts";

const { values } = parseArgs({ options: { state: { type: "string" } } });
const input: unknown = JSON.parse(await text(process.stdin));

if (values.state === undefined || !isDailyInput(input)) {
  process.exit(2);
}

await runDaily(values.state, input);
