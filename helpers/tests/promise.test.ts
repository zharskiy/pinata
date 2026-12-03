import { describe, expect, it } from "vitest";
import { settlesWithin, valueWithin } from "../index.ts";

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
