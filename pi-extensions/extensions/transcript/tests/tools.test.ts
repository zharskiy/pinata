import { describe, expect, it } from "vitest";
import type { ThemeToken, ToolCallView } from "../../../platform/pi-adapter/index.ts";
import { paintRecordingTheme, plainTheme } from "../../../test/framework/index.ts";
import { numbered, rows } from "./support/transcript-rows.ts";

const view = (name: string, args: unknown, patch: Partial<ToolCallView> = {}): ToolCallView => ({
  name,
  args,
  argsComplete: true,
  started: true,
  isPartial: false,
  isError: false,
  expanded: false,
  cwd: "/repo",
  aborted: false,
  ...patch,
});

const done = (text: string, patch: Partial<ToolCallView> = {}, details?: unknown): Partial<ToolCallView> => ({
  result: { text, details, isError: patch.isError, images: 0 },
  ...patch,
});

const draw = (input: ToolCallView, columns = 80) => {
  const { theme, painted, bolded } = paintRecordingTheme();
  const row = rows(input);
  const width = columns - 1;
  const lines = [...(row?.call(width, theme) ?? []), ...(row?.result?.(width, theme) ?? [])];

  return {
    lines: lines.map((line) => (line === "" ? "" : ` ${line}`)),
    painted,
    bolded,
    piBody: row?.piBody,
    dropTiming: row?.dropTiming,
  };
};

const tokenOf = (painted: { token: ThemeToken; text: string }[], text: string) =>
  painted.find((entry) => entry.text === text)?.token;

const enoent = "ENOENT: no such file or directory, access '/Users/me/proj/src/auth/sesion.ts'";

describe("S1 tool row states", () => {
  const read = (patch: Partial<ToolCallView>) => view("read", { path: "src/auth/session.ts" }, patch);

  it("draws the state glyph in its token at column 0 and the title at column 2", () => {
    expect(tokenOf(draw(read({ isPartial: true })).painted, "◌")).toBe("dim");
    expect(tokenOf(draw(read({ started: false })).painted, "◌")).toBe("dim");
    expect(tokenOf(draw(read(done("x"))).painted, "✓")).toBe("success");
    expect(tokenOf(draw(read(done("boom", { isError: true }))).painted, "✗")).toBe("error");
    expect(
      tokenOf(draw(read(done("Operation aborted", { isError: true, aborted: true }))).painted, "⊘"),
    ).toBe("muted");
  });

  it("keeps every line within the width at any width", () => {
    const inputs = [
      read(done(enoent, { isError: true, durationMs: 9000 })),
      view(
        "bash",
        { command: "npm test -- --run" },
        done(`${numbered(9)}\n\nCommand exited with code 1`, { isError: true }),
      ),
      view("edit", { path: "src/stats.py" }, done("ok", {}, { diff: "-1 a\n+1 b" })),
      view("mcp__notes__search", { query: "auth" }, done(numbered(9), { label: "notes/search" })),
    ];

    [1, 2, 3, 5, 8, 12, 40, 80].forEach((columns) => {
      inputs.forEach((input) => {
        draw(input, columns).lines.forEach((line) => {
          expect(plainTheme.width(line)).toBeLessThanOrEqual(Math.max(columns, 1));
        });
      });
    });
  });
});

describe("S2 read", () => {
  const read = (args: unknown, patch: Partial<ToolCallView> = {}) => view("read", args, patch);

  it("titles a read with its path and range, and counts the lines without a hint", () => {
    const drawn = draw(read({ path: "/repo/src/auth/session.ts", offset: 5, limit: 10 }, done(numbered(10))));

    expect(drawn.lines).toEqual([" ✓ read src/auth/session.ts:5-14", "   ↳ 10 lines"]);
  });
});

describe("S3 edit", () => {
  const edit = (diff: string, patch: Partial<ToolCallView> = {}, columns = 80) =>
    draw(view("edit", { path: "src/stats.py" }, done("ok", patch, { diff })), columns);

  it("uses pi's verb and counts the changed lines with a hint", () => {
    const drawn = edit("-1 old\n+1 new");

    expect(drawn.lines).toEqual([
      " ✓ edit src/stats.py",
      "   ↳ Added 1 line, removed 1 line (ctrl+o to expand)",
    ]);
  });

  it("draws the expanded diff itself, and falls back to pi's body when the diff does not parse", () => {
    const expanded = edit("-1 old\n+1 new", { expanded: true });

    expect(expanded.lines.map((line) => line.trimEnd())).toEqual([
      " ✓ edit src/stats.py",
      "   ↳ Added 1 line, removed 1 line",
      "     -1 old",
      "     +1 new",
    ]);
    expect(expanded.piBody).toBe(false);
    expect(edit("@@ -1 +1 @@\n-old\n+new", { expanded: true })).toMatchObject({
      lines: [" ✓ edit src/stats.py"],
      piBody: true,
    });
  });
});

describe("S5 write", () => {
  it("counts the written lines with a hint", () => {
    expect(
      draw(view("write", { path: "/home/me/notes.md", content: numbered(12) }, done("ok"))).lines,
    ).toEqual([" ✓ write ~/notes.md", "   ↳ 12 lines (ctrl+o to expand)"]);
  });
});

describe("S6 bash and powershell", () => {
  const bash = (command: string, patch: Partial<ToolCallView>, columns = 80) =>
    draw(view("bash", { command }, patch), columns);

  it("keeps the tail on success too, with the duration", () => {
    const drawn = bash("npm test -- --run", done(numbered(43), { durationMs: 14_000 }));

    expect(drawn.lines).toEqual([
      " ✓ bash npm test -- --run · 14s",
      "   ↳ ... (40 earlier lines, ctrl+o to expand)",
      "     out 41",
      "     out 42",
      "     out 43",
    ]);
  });

  it("puts the exit code on the title and drops pi's status line from the output", () => {
    const drawn = bash(
      "npm test -- --run",
      done(`${numbered(55)}\n\nCommand exited with code 1`, { isError: true, durationMs: 9000 }),
    );

    expect(drawn.lines).toEqual([
      " ✗ bash npm test -- --run · exit 1 · 9s",
      "   ↳ ... (52 earlier lines, ctrl+o to expand)",
      "     out 53",
      "     out 54",
      "     out 55",
    ]);
  });

  it("marks a stopped command and a timeout, without pi's status lines", () => {
    expect(
      bash(
        "npm run dev",
        done(`${numbered(11)}\n\nCommand aborted`, { isError: true, aborted: true, durationMs: 72_000 }),
      ).lines,
    ).toEqual([
      " ⊘ bash npm run dev · stopped · 1m 12s",
      "   ↳ ... (8 earlier lines, ctrl+o to expand)",
      "     out 9",
      "     out 10",
      "     out 11",
    ]);
    expect(
      bash("sleep 100", done("Command timed out after 30 seconds", { isError: true, durationMs: 30_000 }))
        .lines,
    ).toEqual([" ✗ bash sleep 100 · timed out after 30s"]);
  });
});

describe("S7 grep, find and ls", () => {
  it("counts the results without repeating the verb and without a hint", () => {
    const grep = draw(view("grep", { pattern: "TODO", path: "/repo/src" }, done(numbered(12))));

    expect(grep.lines).toEqual([" ✓ grep TODO in src", "   ↳ 12 matching lines"]);
    expect(draw(view("grep", { pattern: "FIXME" }, done("No matches found"))).lines).toEqual([
      " ✓ grep FIXME",
      "   ↳ No matches",
    ]);
    expect(draw(view("find", { pattern: "**/*.test.ts" }, done(numbered(3)))).lines).toEqual([
      " ✓ find **/*.test.ts",
      "   ↳ 3 files",
    ]);
    expect(draw(view("find", { pattern: "*.md" }, done("No files found matching pattern"))).lines[1]).toBe(
      "   ↳ No files",
    );
    expect(draw(view("ls", { path: "src" }, done(numbered(8)))).lines).toEqual([
      " ✓ ls src",
      "   ↳ 8 entries",
    ]);
    expect(draw(view("ls", {}, done("(empty directory)"))).lines).toEqual([
      " ✓ ls .",
      "   ↳ Empty directory",
    ]);
  });
});

describe("S8 codemode", () => {
  const code =
    'const hits = await tools.grep({ pattern: "login" });\nconst file = await tools.read({ path: hits[0].path });\nreturn file.slice(0, 200);';
  const calls = [
    { name: "grep", args: '{"pattern":"login"}', status: "ok", durationMs: 1_250 },
    {
      name: "read",
      args: '{"path":"src/old.ts"}',
      status: "error",
      durationMs: 3,
      error: "ENOENT: no such file or directory, open 'src/old.ts'",
    },
    { name: "jira/search_issues", args: '{"query":"auth"}', status: "cancelled", cost: 0.0012 },
    { name: "models.classify", args: '{"text":"..."}', status: "running" },
  ];
  const header = "Script completed\nWall time 1.2 seconds\nOutput:\n";
  const title = ' codemode const hits = await tools.grep({ pattern: "login" }); ...';
  const codemode = (patch: Partial<ToolCallView>) => draw(view("codemode", { code }, patch));

  it("summarises the calls, the failed ones and the output lines with a hint", () => {
    const drawn = codemode(done(`${header}${numbered(1611)}`, {}, { calls: calls.slice(0, 3) }));

    expect(drawn.lines).toEqual([
      ` ✓${title}`,
      "   ↳ 3 calls, 1 failed · 1,611 lines of output (ctrl+o to expand)",
    ]);
  });

  it("draws its own call list when expanded: script, calls with nested marks, output", () => {
    const drawn = codemode(
      done(`${header}export function login(user: User) {\n...`, { expanded: true }, { calls }),
    );

    expect(drawn.lines).toEqual([
      ` ✓${title}`,
      "   ↳ 4 calls, 1 failed · 2 lines of output",
      '     const hits = await tools.grep({ pattern: "login" });',
      "     const file = await tools.read({ path: hits[0].path });",
      "     return file.slice(0, 200);",
      "",
      '     ✓ grep {"pattern":"login"} 1s',
      '     ✗ read {"path":"src/old.ts"}',
      "       ENOENT: no such file or directory, open 'src/old.ts'",
      '     ⊘ jira/search_issues {"query":"auth"} <$0.01',
      '     ◌ models.classify {"text":"..."}',
      "",
      "     export function login(user: User) {",
      "     ...",
    ]);
    expect(drawn.piBody).toBe(false);
  });
});

describe("S9 MCP tools", () => {
  const output = [
    '{"results":[{"id":"n-12","title":"Auth flow notes","score":0.92},{"id":"n-13","title":"Login"},',
    '{"id":"n-14","title":"Session tokens","score":0.71},',
    '{"id":"n-15","title":"Refresh flow","score":0.66}]}',
    ...Array.from({ length: 14 }, (_value, index) => `line ${index}`),
  ].join("\n");
  const mcp = (patch: Partial<ToolCallView>, columns = 80) =>
    draw(
      view(
        "mcp__notes__search",
        { query: "auth flow", limit: 2, deep: true },
        { label: "notes/search", ...patch },
      ),
      columns,
    );

  it("titles the call server/tool with pi's key=value args and keeps the head of the output", () => {
    const drawn = mcp(done(output, { label: "notes/search" }));

    expect(drawn.lines).toEqual([
      ' ✓ notes/search query="auth flow" limit=2 deep=true',
      '   ↳ {"results":[{"id":"n-12","title":"Auth flow notes","score":0.92},{"id":"...',
      '     {"id":"n-14","title":"Session tokens","score":0.71},',
      '     {"id":"n-15","title":"Refresh flow","score":0.66}]}',
      "     ... (14 more lines, ctrl+o to expand)",
    ]);
  });
});

describe("S10 unknown tools", () => {
  it("titles the call with the raw name and its args", () => {
    const drawn = draw(view("lint_fix", { paths: ["src"], fix: true }, done("Fixed 3 files")));

    expect(drawn.lines).toEqual([' ✓ lint_fix paths=["src"] fix=true', "   ↳ Fixed 3 files"]);
  });
});

describe("skill reads", () => {
  const skill = (patch: Partial<ToolCallView> = {}, args: unknown = { path: "/repo/skills/tdd/SKILL.md" }) =>
    view("read", args, { skill: { name: "tdd" }, ...patch });

  it("keeps a missing file on the same line", () => {
    const drawn = draw(skill(done(enoent, { isError: true })));

    expect(drawn.lines).toEqual([" [skill] tdd · file not found"]);
  });

  it("cuts a long failure to one line", () => {
    const drawn = draw(skill(done(`EACCES: ${"x".repeat(100)}`, { isError: true })), 40);

    expect(drawn.lines).toHaveLength(1);
    expect(drawn.lines[0]).toMatch(/\.\.\.$/);
    expect(plainTheme.width(drawn.lines[0] ?? "")).toBeLessThanOrEqual(40);
  });
});
