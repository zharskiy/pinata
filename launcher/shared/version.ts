const SAFE_VERSION = /^[0-9A-Za-z][0-9A-Za-z.+-]*$/;

export const isSafeVersion = (version: string) => SAFE_VERSION.test(version);
