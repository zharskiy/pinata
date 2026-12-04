export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export const hasErrorCode = (error: unknown, code: string) =>
  (error as NodeJS.ErrnoException | undefined)?.code === code;
