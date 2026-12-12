import { existsSync, mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { globalRecord } from "../platform/pi-adapter/index.ts";
import { usePrivateTmpdir, useTempDirs } from "./framework/index.ts";
import { startPiSession } from "./framework/pi/index.ts";

type Factory = Parameters<typeof startPiSession>[0]["factory"];

const temp = useTempDirs();
const OLD = new Date(Date.now() - 200 * 86_400_000);
const factories: { prune?: Factory; subagents?: Factory } = {};
const sessions: { dispose(): void }[] = [];

usePrivateTmpdir();

beforeAll(async () => {
  vi.stubEnv("PI_CODING_AGENT_SESSION_DIR", "");
  factories.prune = (await import("../extensions/prune/index.ts")).default;
  factories.subagents = (await import("../extensions/subagents/index.ts")).default;
});

const aged = (path: string) => {
  utimesSync(path, OLD, OLD);
};

const fixtures = () => {
  const agentDir = temp.make("pi-sessionless-agent-");
  const slug = join(agentDir, "sessions", "--project--");
  const sessionFile = join(slug, "old.jsonl");
  const run = join(agentDir, "pi-subagents", "oldid", "agents", "run1");

  mkdirSync(slug, { recursive: true });
  mkdirSync(run, { recursive: true });
  writeFileSync(
    sessionFile,
    `${JSON.stringify({ type: "session", version: 3, id: "old", cwd: agentDir })}\n`,
  );
  writeFileSync(join(run, "manifest.json"), JSON.stringify({ id: "run1", state: "done" }));
  aged(sessionFile);
  aged(join(run, "manifest.json"));
  aged(run);

  return { agentDir, sessionFile, sessionless: join(agentDir, "pi-subagents", "oldid") };
};

const sweptRecord = () => globalRecord<{ swept?: Promise<unknown> }>("prune", () => ({}));

const start = async (order: (keyof typeof factories)[], startSweep: boolean) => {
  const layout = fixtures();
  const [factory, ...extraFactories] = order.map((name) => factories[name] as Factory);
  const record = sweptRecord();

  if (startSweep) {
    delete record.swept;
  } else {
    record.swept = Promise.resolve(undefined);
  }

  const cwd = temp.make("pi-sessionless-cwd-");
  const started = await startPiSession({
    agentDir: layout.agentDir,
    cwd,
    factory,
    extraFactories,
    settings: { defaultProvider: "fake", defaultModel: "m" },
    models: [{ id: "m" }],
  });

  sessions.push(started.session);

  return { ...layout, session: started.session, files: [layout.sessionFile, layout.sessionless] };
};

const ORDERS: [string, (keyof typeof factories)[]][] = [
  ["prune first", ["prune", "subagents"]],
  ["subagents first", ["subagents", "prune"]],
];

describe("sessionless runs subagents announces and prune sweeps", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    sessions.splice(0).forEach((session) => {
      session.dispose();
    });
  });

  it.each(ORDERS)("are swept at session start with %s", async (_order, order) => {
    const { files } = await start(order, true);

    await vi.waitFor(() => expect(files.map(existsSync)).toEqual([false, false]));
  });

  it.each(ORDERS)("are swept by /prune sweep with %s", async (_order, order) => {
    const written: string[] = [];

    vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      written.push(String(chunk));

      return true;
    });

    const started = await start(order, false);

    expect(started.files.map(existsSync)).toEqual([true, true]);

    await started.session.prompt("/prune sweep");

    expect(started.files.map(existsSync)).toEqual([false, false]);
    expect(written.join("")).toMatch(/removed 1 session, 1 agent run/);
  });

  it("stay when only prune is loaded", async () => {
    const written: string[] = [];

    vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      written.push(String(chunk));

      return true;
    });

    const started = await start(["prune"], false);

    await started.session.prompt("/prune sweep");

    expect(started.files.map(existsSync)).toEqual([false, true]);
    expect(written.join("")).toMatch(/removed 1 session(?!, 1 agent run)/);
  });
});
