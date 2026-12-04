import { describe, expect, it } from "vitest";
import { inSequence, pollUntil, settlesWithin, valueWithin } from "../index.ts";

const never = new Promise<never>(() => {});

describe("valueWithin", () => {
  it("gives the promise's value when it settles in time", async () => {
    await expect(valueWithin(Promise.resolve(7), 1_000, "late")).resolves.toBe(7);
  });

  it("gives the fallback when the wait runs out", async () => {
    await expect(valueWithin(never, 10, "late")).resolves.toBe("late");
  });

  it("passes a rejection on", async () => {
    await expect(valueWithin(Promise.reject(new Error("boom")), 1_000, "late")).rejects.toThrow("boom");
  });
});

describe("settlesWithin", () => {
  it("is true when the promise settles in time, even by rejecting", async () => {
    await expect(settlesWithin(Promise.resolve(), 1_000)).resolves.toBe(true);
    await expect(settlesWithin(Promise.reject(new Error("x")), 1_000)).resolves.toBe(true);
  });

  it("is false when the wait runs out", async () => {
    await expect(settlesWithin(never, 10)).resolves.toBe(false);
  });
});

describe("pollUntil", () => {
  it("checks again after the interval until a value comes", async () => {
    const answers = [undefined, undefined, "ready"];
    const check = () => answers.shift();

    await expect(pollUntil(check, 1, () => false)).resolves.toBe("ready");
    expect(answers).toEqual([]);
  });

  it("gives undefined once it gives up, after one check per try", async () => {
    const calls = { checks: 0, giveUps: 0 };
    const check = () => {
      calls.checks += 1;

      return undefined;
    };
    const giveUp = () => {
      calls.giveUps += 1;

      return calls.giveUps >= 2;
    };

    await expect(pollUntil(check, 1, giveUp)).resolves.toBeUndefined();
    expect(calls).toEqual({ checks: 2, giveUps: 2 });
  });

  it("stops in the wait between tries when its signal aborts, without another check", async () => {
    const stop = new AbortController();
    const calls = { checks: 0 };
    const check = () => {
      calls.checks += 1;
      setTimeout(() => stop.abort(), 10);

      return undefined;
    };

    await expect(pollUntil(check, 60_000, () => false, stop.signal)).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(calls).toEqual({ checks: 1 });
  });
});

describe("inSequence", () => {
  it("runs each step after the previous one has finished, with its index", async () => {
    const log: string[] = [];
    const step = async (item: string, index: number) => {
      log.push(`start ${item} ${index}`);

      await new Promise((resolve) => setTimeout(resolve, item === "a" ? 5 : 0));

      log.push(`end ${item}`);
    };

    await expect(inSequence(["a", "b"], step)).resolves.toBeUndefined();
    expect(log).toEqual(["start a 0", "end a", "start b 1", "end b"]);
  });

  it("stops at the first failure and passes it on", async () => {
    const seen: number[] = [];
    const step = (item: number) => {
      seen.push(item);

      return item === 2 ? Promise.reject(new Error("two")) : Promise.resolve();
    };

    await expect(inSequence([1, 2, 3], step)).rejects.toThrow("two");
    expect(seen).toEqual([1, 2]);
  });
});
