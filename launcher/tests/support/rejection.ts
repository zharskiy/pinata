export const rejectionOf = (promise: Promise<unknown>) =>
  promise.then(
    () => undefined,
    (error: Error & { hint?: string }) => error,
  );
