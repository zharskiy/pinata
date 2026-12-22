import { closeSync, openSync, readFileSync, readSync } from "node:fs";
import { open } from "node:fs/promises";
import {
  buildContextEntries,
  type FileEntry,
  migrateSessionEntries,
  parseSessionEntries,
  type SessionEntry,
  SessionManager,
  sessionEntryToContextMessages,
} from "@earendil-works/pi-coding-agent";
import { KIB } from "../../../../shared/helpers/index.ts";
import type { SessionRecord } from "../types/messages.ts";
import type { SessionHeader } from "../types/session.ts";
import type { TranscriptItem } from "../types/view.ts";
import { messageText } from "./message-text.ts";

export const promptRecordEntry = (namespace: string) => `${namespace}:prompt-record`;

type ContentPart = { type?: string; text?: string };

type RawMessage = {
  role?: string;
  toolCallId?: string;
  content?: string | ContentPart[];
};

type RawEntry = {
  id?: string;
  parentSession?: string;
  type?: string;
  customType?: string;
  data?: unknown;
  display?: boolean;
  details?: unknown;
  timestamp?: string;
  content?: string | ContentPart[];
  message?: RawMessage;
};

type PromptRecordData = { providerPayload?: unknown };

const transcriptItem = (entry: RawEntry): TranscriptItem | undefined => {
  if (entry.type === "custom_message") {
    return {
      kind: "custom",
      raw: {
        role: "custom",
        customType: entry.customType ?? "custom",
        content: entry.content ?? "",
        display: entry.display ?? true,
        details: entry.details,
        timestamp: Date.parse(entry.timestamp ?? "") || 0,
      },
    };
  }

  const message = entry.message;

  if (entry.type !== "message" || !message) {
    return undefined;
  }

  if (message.role === "user") {
    return { kind: "user", text: messageText(message.content) };
  }

  if (message.role === "toolResult") {
    return { kind: "tool", toolCallId: message.toolCallId ?? "", raw: message };
  }

  if (message.role !== "assistant") {
    return undefined;
  }

  return { kind: "assistant", raw: message };
};

const parseEntries = (content: string): RawEntry[] => {
  const entries = parseSessionEntries(content);

  migrateSessionEntries(entries);

  return entries as RawEntry[];
};

export const readSessionEntries = (file: string): unknown[] => parseEntries(readFileSync(file, "utf8"));

const HEADER_LIMIT = 64 * KIB;

const headerOf = (line: string): SessionHeader | undefined => {
  const [entry] = parseSessionEntries(line) as RawEntry[];

  if (entry?.type !== "session" || typeof entry.id !== "string") {
    return undefined;
  }

  return typeof entry.parentSession === "string"
    ? { id: entry.id, parentSession: entry.parentSession }
    : { id: entry.id };
};

const lineIn = (buffer: Buffer, bytesRead: number) => {
  const end = buffer.subarray(0, bytesRead).indexOf("\n");

  if (end < 0 && bytesRead === HEADER_LIMIT) {
    return "";
  }

  return buffer.subarray(0, end < 0 ? bytesRead : end).toString("utf8");
};

const firstLineSync = (file: string) => {
  const descriptor = openSync(file, "r");
  const buffer = Buffer.alloc(HEADER_LIMIT);

  try {
    return lineIn(buffer, readSync(descriptor, buffer, 0, HEADER_LIMIT, 0));
  } finally {
    closeSync(descriptor);
  }
};

export const readSessionId = (file: string): string | undefined => {
  try {
    return headerOf(firstLineSync(file))?.id;
  } catch {
    return undefined;
  }
};

const firstLine = async (file: string) => {
  const handle = await open(file, "r");

  try {
    const { bytesRead, buffer } = await handle.read(Buffer.alloc(HEADER_LIMIT), 0, HEADER_LIMIT, 0);

    return lineIn(buffer, bytesRead);
  } finally {
    await handle.close();
  }
};

type SessionHeaderRead = { header: SessionHeader | undefined } | { gone: true } | { error: string };

export const readSessionHeader = async (file: string): Promise<SessionHeaderRead> => {
  try {
    return { header: headerOf(await firstLine(file)) };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;

    return code === "ENOENT" ? { gone: true } : { error: code ?? String(error) };
  }
};

const sessionRecord = (entries: RawEntry[], recordEntry: string): SessionRecord => {
  const recordData = entries
    .filter((entry) => entry.type === "custom" && entry.customType === recordEntry)
    .map((entry) => entry.data as PromptRecordData)
    .at(-1);

  const items = entries.map(transcriptItem).filter((item): item is TranscriptItem => item !== undefined);

  return { providerPayload: recordData?.providerPayload, items };
};

export const parseSessionLines = (lines: readonly string[], recordEntry: string): SessionRecord =>
  sessionRecord(parseEntries(lines.join("\n")), recordEntry);

export const readSessionFile = (file: string, recordEntry: string): SessionRecord =>
  sessionRecord(parseEntries(readFileSync(file, "utf8")), recordEntry);

const SUMMARY_ROLES = ["compactionSummary", "branchSummary"];

const branchItems = (entry: RawEntry): TranscriptItem[] => {
  if (entry.type === "custom") {
    return [{ kind: "entry", customType: entry.customType ?? "", data: entry.data }];
  }

  if (entry.type === "compaction" || entry.type === "branch_summary") {
    return sessionEntryToContextMessages(entry as SessionEntry)
      .filter((message) => SUMMARY_ROLES.includes(message.role))
      .map((raw) => ({ kind: "summary", raw }));
  }

  if (entry.type === "message" && entry.message?.role === "bashExecution") {
    return [{ kind: "bash", raw: entry.message }];
  }

  const item = transcriptItem(entry);

  return item ? [item] : [];
};

type SessionBranch = { items: TranscriptItem[]; custom: { customType: string; data: unknown }[] };

const leafPath = (entries: FileEntry[], leafId: string | null) => {
  if (leafId === null) {
    return [];
  }

  const session = SessionManager.inMemory(undefined, undefined, entries);

  return session.getBranch(session.getEntry(leafId) ? leafId : undefined);
};

export const readSessionBranch = (file: string, leafId: string | null): SessionBranch => {
  const entries = parseEntries(readFileSync(file, "utf8"));
  const branch = buildContextEntries(entries as SessionEntry[], leafId) as RawEntry[];

  const custom = leafPath(entries as FileEntry[], leafId)
    .filter((entry) => entry.type === "custom")
    .map(({ customType, data }) => ({ customType: customType ?? "", data }));

  return { items: branch.flatMap(branchItems), custom };
};
