export const deferred = <T = void>() => {
  const handle = { resolve: (_value: T) => {}, reject: (_error: unknown) => {} };

  const promise = new Promise<T>((resolve, reject) => {
    handle.resolve = resolve;
    handle.reject = reject;
  });

  return {
    promise,
    resolve: (value: T) => handle.resolve(value),
    reject: (error: unknown) => handle.reject(error),
  };
};
