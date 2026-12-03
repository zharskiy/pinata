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
