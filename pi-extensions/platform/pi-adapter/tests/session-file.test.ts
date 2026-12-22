import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { useTempDirs } from "../../../test/framework/index.ts";
import {
  parseSessionLines,
  readSessionBranch,
  readSessionEntries,
  readSessionId,
} from "../runtime/session-file.ts";

const temp = useTempDirs();

const user = JSON.stringify({ type: "message", message: { role: "user", content: "hi" } });

const RECORD = "x:prompt-record";

describe("session file prompt record", () => {
  it("reads the provider payload of the last prompt record", () => {
    const payload = { model: "provider/model", system: "You are explorer.", tools: [{ name: "read" }] };
    const entry = (data: unknown) => JSON.stringify({ type: "custom", customType: RECORD, data });
    const record = parseSessionLines(
      [entry({ providerPayload: { stale: true } }), entry({ providerPayload: payload }), user],
      RECORD,
    );

    expect(record.providerPayload).toEqual(payload);
  });

  it("has no payload without a prompt record", () => {
    expect(parseSessionLines([user], RECORD).providerPayload).toBeUndefined();
  });

  it("keeps the transcript of an old session file", () => {
    const lines = [
      JSON.stringify({ type: "session", id: "s", cwd: "/repo" }),
      user,
      JSON.stringify({ type: "message", message: { role: "hookMessage", content: "hook" } }),
      JSON.stringify({ type: "compaction", summary: "earlier", firstKeptEntryIndex: 1 }),
      JSON.stringify({ type: "custom_message", customType: "note", content: "noted", display: true }),
      '{"type":"message","message":{"role":"user"',
    ];

    const { items } = parseSessionLines(lines, RECORD);

    expect(items).toEqual([
      { kind: "user", text: "hi" },
      {
        kind: "custom",
        raw: {
          role: "custom",
          customType: "note",
          content: "noted",
          display: true,
          details: undefined,
          timestamp: 0,
        },
      },
    ]);
  });
});

describe("session file entries", () => {
  it("migrates an old session file as pi does", () => {
    const file = join(temp.make("pi-session-file-"), "old.jsonl");
    const lines = [
      { type: "session", id: "s", cwd: "/repo" },
      { type: "message", message: { role: "user", content: "hi" } },
      { type: "message", message: { role: "hookMessage", content: "hook" } },
      { type: "compaction", summary: "earlier", firstKeptEntryIndex: 1 },
    ];

    writeFileSync(file, lines.map((line) => JSON.stringify(line)).join("\n"));

    const [, kept, hook, compaction] = readSessionEntries(file) as {
      id?: string;
      message?: { role: string };
      firstKeptEntryId?: string;
      firstKeptEntryIndex?: number;
    }[];

    expect(hook?.message?.role).toBe("custom");
    expect(compaction?.firstKeptEntryId).toBe(kept?.id);
    expect(compaction?.firstKeptEntryIndex).toBeUndefined();
  });
});

describe("session branch", () => {
  const custom = (id: string, parentId: string | null) => ({
    type: "custom",
    id,
    parentId,
    customType: "note",
    data: id,
  });

  const message = (id: string, parentId: string | null, text: string) => ({
    type: "message",
    id,
    parentId,
    message: { role: "user", content: text },
  });

  const entries = [
    { type: "session", version: 3, id: "s", cwd: "/repo" },
    custom("c1", null),
    message("m1", "c1", "first"),
    message("m2", "m1", "abandoned"),
    custom("c2", "m2"),
    message("m3", "m1", "kept"),
    {
      type: "compaction",
      id: "k",
      parentId: "m3",
      summary: "earlier",
      firstKeptEntryId: "m3",
      tokensBefore: 1,
    },
    custom("c3", "k"),
  ];

  const branchOf = (leafId: string | null, lines: object[] = entries) => {
    const file = join(temp.make("pi-session-branch-"), "session.jsonl");

    writeFileSync(file, lines.map((line) => JSON.stringify(line)).join("\n"));

    const { items, custom } = readSessionBranch(file, leafId);

    return {
      items: items.map((item) => (item.kind === "user" ? item.text : item.kind)),
      custom: custom.map((entry) => entry.data),
    };
  };

  it("follows the leaf's own branch", () => {
    expect(branchOf("c2")).toEqual({ items: ["entry", "first", "abandoned", "entry"], custom: ["c1", "c2"] });
  });

  it("keeps the custom entries a compaction dropped from the transcript", () => {
    expect(branchOf("c3")).toEqual({ items: ["summary", "kept", "entry"], custom: ["c1", "c3"] });
  });

  it("falls back to the last entry for an unknown leaf and is empty for none", () => {
    expect(branchOf("gone")).toEqual(branchOf("c3"));
    expect(branchOf(null)).toEqual({ items: [], custom: [] });
  });

  it("reads a file without a header as an old, unbranched one", () => {
    expect(branchOf("m1", entries.slice(1))).toEqual({
      items: ["summary", "entry"],
      custom: ["c1", "c2", "c3"],
    });
  });

  it("is empty for a file without entries", () => {
    expect(branchOf("m1", entries.slice(0, 1))).toEqual({ items: [], custom: [] });
    expect(branchOf("m1", [])).toEqual({ items: [], custom: [] });
  });
});

describe("session id", () => {
  it("reads the session id from the header and nothing from a missing or headerless file", () => {
    const dir = temp.make("pi-session-id-");
    const named = join(dir, "renamed.jsonl");
    const headerless = join(dir, "headerless.jsonl");

    writeFileSync(named, `${JSON.stringify({ type: "session", id: "s-1", cwd: "/repo" })}\n`);
    writeFileSync(
      headerless,
      `${JSON.stringify({ type: "message", message: { role: "user", content: "hi" } })}\n`,
    );

    expect([named, headerless, join(dir, "missing.jsonl")].map(readSessionId)).toEqual([
      "s-1",
      undefined,
      undefined,
    ]);
  });

  it("reads the session id from the first line only", () => {
    const file = join(temp.make("pi-session-id-"), "late.jsonl");

    writeFileSync(file, `${user}\n${JSON.stringify({ type: "session", id: "s-late", cwd: "/repo" })}\n`);

    expect(readSessionId(file)).toBeUndefined();
  });

  it("reads no session id from an empty, headerless or blank-first file, or one whose first line passes 64 KiB", () => {
    const dir = temp.make("pi-session-header-");
    const header = JSON.stringify({ type: "session", id: "s-1", cwd: "x".repeat(64 * 1024) });
    const files = { empty: "", headerless: `${user}\n`, blank: `\n${header}\n`, long: `${header}\n` };

    Object.entries(files).forEach(([name, text]) => {
      writeFileSync(join(dir, name), text);
    });

    expect(Object.keys(files).map((name) => readSessionId(join(dir, name)))).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });
});
