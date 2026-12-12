import { open } from "node:fs/promises";
import { isPlainObject, KIB, parseJsonOrUndefined } from "../../../../../shared/helpers/index.ts";

export type SessionHeader = { id: string; parentSession?: string };

export type HeaderRead = { header: SessionHeader | undefined } | { gone: true } | { error: string };

const HEADER_LIMIT = 64 * KIB;

const headerOf = (line: string): SessionHeader | undefined => {
  const text = line.trim();
  const entry = text === "" ? undefined : parseJsonOrUndefined(text);

  if (!isPlainObject(entry) || entry.type !== "session" || typeof entry.id !== "string") {
    return undefined;
  }

  return typeof entry.parentSession === "string"
    ? { id: entry.id, parentSession: entry.parentSession }
    : { id: entry.id };
};

const firstLine = async (file: string) => {
  const handle = await open(file, "r");

  try {
    const { bytesRead, buffer } = await handle.read(Buffer.alloc(HEADER_LIMIT), 0, HEADER_LIMIT, 0);
    const end = buffer.subarray(0, bytesRead).indexOf("\n");

    if (end < 0 && bytesRead === HEADER_LIMIT) {
      return "";
    }

    return buffer.subarray(0, end < 0 ? bytesRead : end).toString("utf8");
  } finally {
    await handle.close();
  }
};

export const readHeader = async (file: string): Promise<HeaderRead> => {
  try {
    return { header: headerOf(await firstLine(file)) };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;

    return code === "ENOENT" ? { gone: true } : { error: code ?? String(error) };
  }
};
