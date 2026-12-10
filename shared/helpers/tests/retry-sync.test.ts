import { describe, expect, it } from "vitest";
import { retrySync, withFileOutageRetry } from "../index.ts";

const failure = (code: string) => Object.assign(new Error(code), { code });

const failingTimes = (count: number, code: string) => {
  const calls = { made: 0 };
  const action = () => {
    calls.made += 1;

    if (calls.made <= count) {
      throw failure(code);
    }

    return calls.made;
  };

  return { calls, action };
};

describe("retrySync", () => {
  it("retries a missing-file or too-many-files error until the action succeeds", () => {
    const missing = failingTimes(2, "ENOENT");
    const crowded = failingTimes(1, "EMFILE");

    expect(retrySync(missing.action)).toBe(3);
    expect(retrySync(crowded.action)).toBe(2);
  });

  it("throws any other error at once", () => {
    const denied = failingTimes(5, "EACCES");

    expect(() => retrySync(denied.action)).toThrow("EACCES");
    expect(denied.calls.made).toBe(1);
  });

  it("gives up with the last error once the time runs out", () => {
    const missing = failingTimes(Number.POSITIVE_INFINITY, "ENOENT");
    const clock = {
      time: 0,
      now: () => clock.time,
      pause: (ms: number) => {
        clock.time += ms;
      },
    };

    expect(() => retrySync(missing.action, { withinMs: 120, clock })).toThrow("ENOENT");
    expect(clock.time).toBe(120);
    expect(missing.calls.made).toBe(4);
  });
});

describe("withFileOutageRetry", () => {
  it("keeps a spent outage budget spent through an error that is not an outage", () => {
    const clock = {
      time: 0,
      now: () => clock.time,
      pause: (ms: number) => {
        clock.time += ms;
      },
    };
    const outcome = { code: "ENOENT", calls: 0 };
    const write = withFileOutageRetry(
      () => {
        outcome.calls += 1;

        throw failure(outcome.code);
      },
      { clock },
    );

    expect(() => write()).toThrow("ENOENT");

    outcome.code = "EACCES";

    expect(() => write()).toThrow("EACCES");

    outcome.code = "EMFILE";
    outcome.calls = 0;

    const spent = clock.time;

    expect(() => write()).toThrow("EMFILE");
    expect(clock.time).toBe(spent);
    expect(outcome.calls).toBe(1);
  });
});
