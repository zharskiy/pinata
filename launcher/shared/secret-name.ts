import { extname } from "node:path";
import { parsedUrl } from "../../shared/helpers/index.ts";
import { looksLikeJwt } from "./placeholder.ts";

const SECRET_NAME = /(TOKEN|SECRET|KEY|PASSWORD|PASSWD|PASSPHRASE|CREDENTIAL|JWT)/i;

export const isSecretName = (name: string) => SECRET_NAME.test(name);

const KEY_MATERIAL = new Set([".pem", ".key", ".p12", ".pfx", ".jks", ".keystore"]);

const SECRET_FILES = new Set([
  "auth.json",
  "mcp-auth.json",
  ".npmrc",
  ".netrc",
  ".pypirc",
  ".git-credentials",
]);

const SECRET_DIRS = new Set(["secrets", ".secrets", "credentials", ".credentials"]);

const SOURCE_FILES = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".mjs", ".cjs", ".md", ".css", ".html"]);

export const isSecretFileName = (name: string) => {
  const lower = name.toLowerCase();

  return (
    SECRET_FILES.has(lower) ||
    lower.startsWith(".env") ||
    lower.startsWith("id_") ||
    KEY_MATERIAL.has(extname(lower)) ||
    (!SOURCE_FILES.has(extname(lower)) && isSecretName(name))
  );
};

export const isSecretDirName = (name: string) => SECRET_DIRS.has(name.toLowerCase());

export const isAuthLikeHeader = (name: string) => {
  const lower = name.toLowerCase();

  return lower !== "proxy-authorization" && (lower === "authorization" || isSecretName(lower));
};

export const hasUrlUserinfo = (url: unknown) => {
  const parts = parsedUrl(url);

  return parts !== undefined && (parts.username !== "" || parts.password !== "");
};

const SCHEME_PREFIX = /^(bearer|basic|token)\s+\S/i;

export const isSecretShapedValue = (value: string) =>
  SCHEME_PREFIX.test(value.trim()) || looksLikeJwt(value.trim()) || hasUrlUserinfo(value);
