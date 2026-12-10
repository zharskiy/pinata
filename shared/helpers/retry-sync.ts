import { hasErrorCode } from "./errors.ts";

const RETRY_PAUSE_MS = 50;

const FILE_OUTAGE_MS = 2000;

export interface OutageClock {
  now: () => number;
  pause: (ms: number) => void;
}

interface OutageBudget {
  failing: boolean;
}

interface RetryOptions {
  retryable?: (error: unknown) => boolean;
  withinMs?: number;
  clock?: OutageClock;
}

const isFileOutage = (error: unknown) => hasErrorCode(error, "ENOENT") || hasErrorCode(error, "EMFILE");

export const pauseSync = (ms: number) => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

const systemClock: OutageClock = { now: () => Date.now(), pause: pauseSync };

export const createOutageBudget = (): OutageBudget => ({ failing: false });

const retryUntil = <T>(
  action: () => T,
  retryable: (error: unknown) => boolean,
  deadline: number,
  clock: OutageClock,
): T => {
  try {
    return action();
  } catch (error) {
    if (!retryable(error) || clock.now() >= deadline) {
      throw error;
    }

    clock.pause(Math.min(RETRY_PAUSE_MS, Math.max(0, deadline - clock.now())));

    return retryUntil(action, retryable, deadline, clock);
  }
};

export const retrySync = <T>(
  action: () => T,
  { retryable = isFileOutage, withinMs = FILE_OUTAGE_MS, clock = systemClock }: RetryOptions = {},
): T => retryUntil(action, retryable, clock.now() + withinMs, clock);

export const withFileOutageRetry = <A extends unknown[], T>(
  action: (...args: A) => T,
  { budget = createOutageBudget(), clock = systemClock }: { budget?: OutageBudget; clock?: OutageClock } = {},
) => {
  return (...args: A): T => {
    try {
      const value = retrySync(() => action(...args), {
        retryable: (error) => !budget.failing && isFileOutage(error),
        clock,
      });

      budget.failing = false;

      return value;
    } catch (error) {
      if (isFileOutage(error)) {
        budget.failing = true;
      }

      throw error;
    }
  };
};
