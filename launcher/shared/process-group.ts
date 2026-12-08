export const signalGroup = (pid: number | undefined, signal: NodeJS.Signals) => {
  if (pid === undefined) {
    return;
  }

  try {
    process.kill(-pid, signal);
  } catch {
    return;
  }
};
