import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { useTempDirs } from "../../../test/framework/index.ts";
import { readSessionHeader } from "../runtime/session-file.ts";

const temp = useTempDirs();

const LIMIT = 64 * 1024;

const header = (fields: Record<string, unknown>) =>
  JSON.stringify({ type: "session", version: 3, ...fields });

const HEADERS: [string, string, { id: string; parentSession?: string } | undefined][] = [
  ["valid", `${header({ id: "s-1" })}\n{"type":"message"}\n`, { id: "s-1" }],
  [
    "parent",
    `${header({ id: "s-2", parentSession: "/p.jsonl" })}\n`,
    { id: "s-2", parentSession: "/p.jsonl" },
  ],
  ["noNewline", header({ id: "s-3" }), { id: "s-3" }],
  ["missingId", `${header({})}\n`, undefined],
  ["numericId", `${header({ id: 7 })}\n`, undefined],
  ["numericParent", `${header({ id: "s-4", parentSession: 7 })}\n`, { id: "s-4" }],
  ["wrongType", `${JSON.stringify({ type: "message", id: "s-5" })}\n`, undefined],
  ["overLong", `${header({ id: "s-6", cwd: "x".repeat(LIMIT) })}\n`, undefined],
  [
    "atLimit",
    `${header({ id: "s-7", cwd: "x".repeat(LIMIT - header({ id: "s-7", cwd: "" }).length - 1) })}\n`,
    { id: "s-7" },
  ],
  ["empty", "", undefined],
  ["blankFirst", `\n${header({ id: "s-8" })}\n`, undefined],
  ["nonJson", "not json\n", undefined],
  ["array", "[1]\n", undefined],
  ["nullLine", "null\n", undefined],
  ["string", '"session"\n', undefined],
  ["crlf", `${header({ id: "s-9" })}\r\n{}\r\n`, { id: "s-9" }],
  ["crOnly", `${header({ id: "s-10" })}\r{}\r`, undefined],
  ["crPadded", `\r${header({ id: "s-11" })}\r\n`, { id: "s-11" }],
  ["bom", `﻿${header({ id: "s-12" })}\n`, { id: "s-12" }],
  ["spaced", `   ${header({ id: "s-13" })}   \n`, { id: "s-13" }],
];

describe("the session header", () => {
  it.each(HEADERS)("of a %s first line is read as pi reads it", async (name, text, expected) => {
    const file = join(temp.make("pi-test-session-header-"), name);

    writeFileSync(file, text);

    expect(await readSessionHeader(file)).toEqual({ header: expected });
  });

  it("tells a vanished file and a folder apart from a header", async () => {
    const dir = temp.make("pi-test-session-header-");

    mkdirSync(join(dir, "folder.jsonl"));

    expect(await readSessionHeader(join(dir, "missing.jsonl"))).toEqual({ gone: true });
    expect(await readSessionHeader(join(dir, "folder.jsonl"))).toEqual({ error: "EISDIR" });
  });

  it.skipIf(process.getuid?.() === 0)("fails on an unreadable file", async () => {
    const file = join(temp.make("pi-test-session-header-"), "locked.jsonl");

    writeFileSync(file, `${header({ id: "s-1" })}\n`);
    chmodSync(file, 0o000);

    expect(await readSessionHeader(file)).toEqual({ error: "EACCES" });
  });
});
