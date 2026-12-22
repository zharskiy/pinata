import { timerSlot } from "../../../../../shared/helpers/index.ts";
import type { AgentRecord } from "../model/agent-record.ts";
import type { Bus } from "../model/events.ts";

const TICK_RUNNING_MS = 100;

const TICK_IDLE_MS = 1_000;

export const tickFor = (records: AgentRecord[], linger: boolean): number | undefined => {
  if (records.some((record) => record.state === "running" || record.state === "grace")) {
    return TICK_RUNNING_MS;
  }

  if (records.some((record) => record.state === "queued") || (linger && records.length > 0)) {
    return TICK_IDLE_MS;
  }

  return undefined;
};

type Throttle = { call(): void; cancel(): void };

const createThrottle = (run: () => void, intervalMs: () => number): Throttle => {
  const slot = timerSlot({ unref: true });
  let last = Number.NEGATIVE_INFINITY;

  const fire = () => {
    slot.clear();
    last = Date.now();
    run();
  };

  return {
    call: () => {
      if (slot.armed()) {
        return;
      }

      const wait = last + intervalMs() - Date.now();

      if (wait <= 0) {
        fire();
        return;
      }

      slot.arm(fire, wait);
    },
    cancel: slot.clear,
  };
};

type AgentWatch = {
  relevant(record: AgentRecord): boolean;
  tickMs(): number | undefined;
  throttleMs(): number;
  onChange(): void;
  onTick?(): void;
};

export const watchAgents = (bus: Bus, watch: AgentWatch): (() => void) => {
  const slot = timerSlot({ unref: true });
  let armedMs: number | undefined;

  const arm = () => {
    const wanted = watch.tickMs();

    if (wanted === armedMs) {
      return;
    }

    slot.clear();
    armedMs = wanted;

    if (wanted !== undefined) {
      slot.arm(tick, wanted);
    }
  };

  const tick = () => {
    slot.clear();
    armedMs = undefined;
    (watch.onTick ?? watch.onChange)();
    arm();
  };

  const throttled = createThrottle(() => {
    watch.onChange();
    arm();
  }, watch.throttleMs);

  const off = bus.on("agent:changed", (record) => {
    if (watch.relevant(record)) {
      throttled.call();
      arm();
    }
  });

  arm();

  return () => {
    off();
    throttled.cancel();
    slot.clear();
  };
};
