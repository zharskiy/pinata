import { constants } from "node:os";
import { hasErrorCode } from "./errors.ts";

const SIGNAL_EXIT_BASE = 128;

export const isProcessAlive = (pid: number) => {
  try {
    process.kill(pid, 0);

    return true;
  } catch (error) {
    return hasErrorCode(error, "EPERM");
  }
};

export const signalExitCode = (signal: NodeJS.Signals) => SIGNAL_EXIT_BASE + constants.signals[signal];

export interface SignalSource {
  on(signal: NodeJS.Signals, listener: () => void): unknown;
  off(signal: NodeJS.Signals, listener: () => void): unknown;
}

export const onSignals = <S extends NodeJS.Signals>(
  source: SignalSource,
  signals: readonly S[],
  listener: (signal: S) => void,
) => {
  const bound = signals.map((signal) => ({ signal, handle: () => listener(signal) }));

  bound.forEach(({ signal, handle }) => {
    source.on(signal, handle);
  });

  return () => {
    bound.forEach(({ signal, handle }) => {
      source.off(signal, handle);
    });
  };
};
