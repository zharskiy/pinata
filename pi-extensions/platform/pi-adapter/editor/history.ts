import { contentText } from "@earendil-works/pi-ai";
import type { ExtensionContext, SessionEntry, SessionStartEvent } from "@earendil-works/pi-coding-agent";

export type HistoryRecord = { inputs?: Set<string>; seed?: string[] };

export type EditorHistory = {
  record(text: string): void;
  replay(add: (text: string) => void): void;
};

const SEEDED_REASONS: ReadonlySet<SessionStartEvent["reason"]> = new Set(["resume", "fork"]);

const userText = (entry: SessionEntry) =>
  entry.type === "message" && entry.message.role === "user" ? contentText(entry.message.content, "") : "";

export const seedHistory = (
  record: HistoryRecord,
  reason: SessionStartEvent["reason"],
  ctx: ExtensionContext,
) => {
  record.seed = SEEDED_REASONS.has(reason)
    ? ctx.sessionManager.buildContextEntries().map(userText).filter(Boolean)
    : undefined;
};

export const takeHistory = (record: HistoryRecord): EditorHistory => {
  record.inputs ??= new Set();

  const inputs = record.inputs;
  const seed = record.seed ?? [];

  record.seed = undefined;

  return {
    record: (text) => {
      const input = text.trim();

      inputs.delete(input);

      if (input) {
        inputs.add(input);
      }
    },
    replay: (add) => {
      [...inputs, ...seed.splice(0)].forEach(add);
    },
  };
};
