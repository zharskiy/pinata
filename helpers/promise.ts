import { setTimeout as sleep } from "node:timers/promises";

export const valueWithin = <T, F>(promise: Promise<T>, ms: number, fallback: F): Promise<T | F> => {
  const timer: { handle?: NodeJS.Timeout } = {};
  const late = new Promise<F>((resolve) => {
    timer.handle = setTimeout(() => resolve(fallback), ms);
  });

  return Promise.race([promise, late]).finally(() => clearTimeout(timer.handle));
};

export const settlesWithin = (promise: Promise<unknown>, ms: number) =>
  valueWithin(
    promise.then(
      () => true,
      () => true,
    ),
    ms,
    false,
  );

export const pollUntil = async <T>(
  check: () => Promise<T | undefined> | T | undefined,
  intervalMs: number,
  giveUp: () => boolean,
): Promise<T | undefined> => {
  const value = await check();

  if (value !== undefined || giveUp()) {
    return value;
  }

  await sleep(intervalMs);

  return pollUntil(check, intervalMs, giveUp);
};

export const inSequence = <T>(items: readonly T[], step: (item: T, index: number) => unknown) =>
  items.reduce<Promise<void>>(
    (previous, item, index) =>
      previous.then(async () => {
        await step(item, index);
      }),
    Promise.resolve(),
  );
