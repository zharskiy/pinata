export const parsedUrl = (value: unknown) =>
  typeof value === "string" && URL.canParse(value) ? new URL(value) : undefined;
