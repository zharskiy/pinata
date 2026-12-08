export const parsedUrl = (value: unknown) =>
  typeof value === "string" && URL.canParse(value) ? new URL(value) : undefined;

export const hrefWithoutUserinfo = (url: URL) => {
  url.username = "";

  url.password = "";

  return url.href;
};
