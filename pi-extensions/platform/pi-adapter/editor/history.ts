import { contentText } from "@earendil-works/pi-ai";
import type { ExtensionContext, SessionEntry, SessionStartEvent } from "@earendil-works/pi-coding-agent";

export type HistoryRecord = { inputs?: Set<string>; seed?: string[] };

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

export const takeHistory = (record: HistoryRecord) => {
  record.inputs ??= new Set();

  const { inputs } = record;

  (record.seed ?? []).forEach((text) => {
    inputs.delete(text);
    inputs.add(text);
  });
  record.seed = undefined;

  return inputs;
};
