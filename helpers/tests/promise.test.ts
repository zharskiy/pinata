import { describe, expect, it } from "vitest";
import { pollUntil, settlesWithin, valueWithin } from "../index.ts";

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
});
