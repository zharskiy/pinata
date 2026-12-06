import { DefaultPackageManager } from "@earendil-works/pi-coding-agent";

type PiPackageSource =
  | { type: "npm"; name: string; version?: string }
  | { type: "git"; repo: string; host: string; path: string; ref?: string }
  | { type: "local"; path: string };

type ParseSource = (this: DefaultPackageManager, source: string) => PiPackageSource;

const manager = DefaultPackageManager.prototype;

const found: unknown = Reflect.get(manager, "parseSource");

if (typeof found !== "function") {
  throw new Error(
    "pi's DefaultPackageManager has no parseSource any more: find the function pi now reads package sources with and call it here, so the comparison still runs against pi",
  );
}

const parseSource = found as ParseSource;

/**
 * Pi's own reading of a package source: `DefaultPackageManager.parseSource`, which pi keeps private.
 * It reads no instance state, so it runs on the prototype without a settings manager. Only the parts
 * pinata reads are kept.
 */
export const piPackageSource = (source: string): PiPackageSource => {
  const parsed = parseSource.call(manager, source);

  if (parsed.type === "npm") {
    return {
      type: "npm",
      name: parsed.name,
      ...(parsed.version === undefined ? {} : { version: parsed.version }),
    };
  }

  if (parsed.type === "local") {
    return { type: "local", path: parsed.path };
  }

  const { repo, host, path, ref } = parsed;

  return { type: "git", repo, host, path, ...(ref === undefined ? {} : { ref }) };
};
