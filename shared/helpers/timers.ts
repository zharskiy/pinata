export const timerSlot = (options: { unref: boolean }) => {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const clear = () => {
    clearTimeout(timer);
    timer = undefined;
  };

  const arm = (run: () => void, ms: number) => {
    clear();
    timer = setTimeout(run, ms);

    if (options.unref) {
      timer.unref?.();
    }
  };

  const armed = () => timer !== undefined;

  return { arm, armed, clear };
};
