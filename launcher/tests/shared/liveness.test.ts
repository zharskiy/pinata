import { spawn } from "node:child_process";
import { once } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const startOf = vi.hoisted(() => ({
  fail: false,
  failure: "tool" as "tool" | "process",
  calls: [] as number[],
}));

vi.mock("../../shared/process-start.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../shared/process-start.ts")>();

  const readProcessStart = async (pid: number) => {
    startOf.calls.push(pid);

    return startOf.fail ? { failed: startOf.failure } : actual.readProcessStart(pid);
  };

  return {
    readProcessStart,
    processStart: async (pid: number) => {
      const reading = await readProcessStart(pid);

      return "start" in reading ? reading.start : undefined;
    },
  };
});

const load = async () => {
  vi.resetModules();

  return import("../../shared/liveness.ts");
};

beforeEach(() => {
  startOf.fail = false;
  startOf.failure = "tool";
  startOf.calls = [];
});

afterEach(() => {
  vi.useRealTimers();
  vi.resetModules();
});

const HOUR_MS = 3_600_000;

const readStart = async (pid: number) => {
  const actual = await vi.importActual<typeof import("../../shared/process-start.ts")>(
    "../../shared/process-start.ts",
  );

  return actual.readProcessStart(pid);
};

const utcSeconds = (start: string) => {
  const [, month, day, time, year] = start.split("-");

  return Date.parse(`${month} ${day} ${year} ${time} UTC`) / 1000;
};

const sleeper = async () => {
  const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"]);

  await once(child, "spawn");

  return child;
};

describe("isLive", () => {
  it("counts a running pid as live when the start-time tool itself failed to run", async () => {
    const { isLive } = await load();
    const holder = await sleeper();

    try {
      startOf.fail = true;

      expect(await isLive({ pid: holder.pid, start: "Mon-Nov-9-00:00:00-2026" })).toBe(true);
    } finally {
      holder.kill();
    }
  });

  it("counts a running pid as dead when its start time is not obtainable for that pid", async () => {
    const { isLive } = await load();
    const holder = await sleeper();

    try {
      startOf.fail = true;
      startOf.failure = "process";

      expect(await isLive({ pid: holder.pid, start: "Mon-Nov-9-00:00:00-2026" })).toBe(false);
    } finally {
      holder.kill();
    }
  });

  it("still counts a running pid with another recorded start time as dead", async () => {
    const { isLive } = await load();
    const holder = await sleeper();

    try {
      expect(await isLive({ pid: holder.pid, start: "Thu-Jan-1-00:00:00-1970" })).toBe(false);
    } finally {
      holder.kill();
    }
  });

  it("keeps a live owner live after the wall clock steps an hour ahead", async () => {
    const { isLive, processMark } = await load();
    const own = await processMark();
    const holder = await sleeper();

    try {
      const reading = await readStart(holder.pid ?? 0);
      const other = { pid: holder.pid, start: "start" in reading ? reading.start : "" };

      vi.setSystemTime(Date.now() + HOUR_MS);

      expect(await isLive(own)).toBe(true);
      expect(await isLive(other)).toBe(true);
    } finally {
      holder.kill();
    }
  });

  it.runIf(process.platform === "darwin")(
    "counts a running pid as dead when its mark has an older release's format without the UTC marker",
    async () => {
      const { isLive } = await load();
      const holder = await sleeper();

      try {
        const reading = await readStart(holder.pid ?? 0);
        const start = "start" in reading ? reading.start.replace(/-UTC$/, "") : "";

        expect(start).toMatch(/\d{4}$/);
        expect(await isLive({ pid: holder.pid, start })).toBe(false);
      } finally {
        holder.kill();
      }
    },
  );

  it("judges its own mark without reading its start time again", async () => {
    const { isLive, processMark } = await load();
    const mark = await processMark();

    startOf.calls = [];

    expect(await isLive(mark)).toBe(true);
    expect(startOf.calls).toEqual([]);
  });
});

describe("processMark", () => {
  it("refuses to make a mark when its own start time cannot be read, and retries the read next time", async () => {
    const { processMark } = await load();

    startOf.fail = true;

    await expect(processMark()).rejects.toThrow(`cannot read the start time of process ${process.pid}`);

    startOf.fail = false;

    expect(await processMark()).toMatchObject({ pid: process.pid, start: expect.stringMatching(/.+/) });
  });
});

describe("readProcessStart", () => {
  it("reads a live pid and reports a pid without a process as a process failure, not a tool failure", async () => {
    const holder = await sleeper();

    try {
      expect(await readStart(holder.pid ?? 0)).toEqual({ start: expect.stringMatching(/.+/) });
    } finally {
      holder.kill();
    }

    await once(holder, "exit");

    expect(await readStart(holder.pid ?? 0)).toEqual({ failed: "process" });
  });

  it.runIf(process.platform === "darwin")(
    "reads the start of a process in UTC whatever the local zone",
    async () => {
      const spawnedAt = Date.now() / 1000;
      const holder = await sleeper();

      try {
        const reading = await readStart(holder.pid ?? 0);
        const start = "start" in reading ? utcSeconds(reading.start) : Number.NaN;

        expect(Math.abs(start - spawnedAt)).toBeLessThanOrEqual(5);
      } finally {
        holder.kill();
      }
    },
  );
});
