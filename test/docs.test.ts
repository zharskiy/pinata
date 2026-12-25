import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, normalize } from "node:path";
import { describe, expect, it } from "vitest";

type Line = { text: string; number: number };

const ROOT = join(import.meta.dirname, "..");
const MAX_LINE = 500;
const EXCLUDED = [
  /^future-plans\//,
  /(?:^|\/)node_modules\//,
  /(?:^|\/)CHANGELOG\.md$/,
  /^pi-extensions\/extensions\/[^/]+\/prompts\//,
  /^pi-extensions\/extensions\/subagents\/agents\//,
  /^pi-extensions\/skills\//,
  /^pi-extensions\/platform\/shared\/handoff\/handoff-prompt\.md$/,
  /^launcher\/provision\/default-context\.md$/,
];
const BUDGETS: Record<string, number> = {
  "AGENTS.md": 5_800,
  "ARCHITECTURE.md": 10_000,
  "README.md": 11_000,
  "MIGRATION.md": 5_000,
  "pi-extensions/extensions/subagents/ARCHITECTURE.md": 11_000,
  "pi-extensions/platform/pi-adapter/ARCHITECTURE.md": 12_000,
  "pi-extensions/extensions/transcript/ARCHITECTURE.md": 7_000,
  "pi-extensions/extensions/prune/core/sweep/ARCHITECTURE.md": 8_000,
  "pi-extensions/extensions/subagents/README.md": 9_000,
  "launcher/ARCHITECTURE.md": 32_000,
  "launcher/THREAT-MODEL.md": 18_500,
  "launcher/CONFIGURATION.md": 26_500,
  "launcher/README.md": 11_000,
  "launcher/TOOL-CREDENTIALS.md": 6_000,
  "pi-extensions/test/evals/README.md": 3_400,
  "examples/company/README.md": 9_000,
  ".agents/skills/new-extension/SKILL.md": 15_600,
  ".agents/skills/readme/SKILL.md": 5_700,
  ".agents/skills/release/SKILL.md": 21_100,
  ".agents/skills/tests/SKILL.md": 12_600,
  ".agents/skills/update-pi/SKILL.md": 12_400,
};
const CLASS_BUDGETS: [RegExp, number][] = [
  [/^(?:pi-extensions\/(?:extensions|platform)\/[^/]+|pi-extensions\/test\/framework)\/README\.md$/, 5_000],
  [
    /^(?:pi-extensions\/(?:extensions|platform)\/[^/]+|pi-extensions\/test\/framework)\/ARCHITECTURE\.md$/,
    6_000,
  ],
];
const SKILL_FILE = /^\.agents\/skills\/[^/]+\/SKILL\.md$/;
const FENCE = /^\s*(?:```|~~~)/;
const INLINE_CODE = /(`+)(.+?)\1/g;
const LINK = /!?\[[^\]]*\]\(<?([^)\s>]+)>?(?:\s+"[^"]*")?\)/g;
const HEADING = /^#{1,6}\s+(.+?)\s*#*\s*$/;
const HTML_ANCHOR = /<a\s+(?:name|id)="([^"]+)"/g;
const EXTERNAL = /^[a-z][a-z0-9+.-]*:/i;
const REPO_PATH =
  /^(?:pi-extensions|extensions|platform|shared\/common|shared\/helpers|common|helpers|launcher|test|skills|\.agents|\.github)\/[^\s<*{…]*\.[A-Za-z0-9]+$/;
const BUILT_PATH = /^(?:launcher\/dist|pi-extensions\/test\/evals\/\.results)(?:\/|$)/;
const CUT_NOT_RAISE =
  "Cut restatement of code (narration, file lists, constants, history) instead of raising the cap; see AGENTS.md for what a doc holds.";

const git = (...args: string[]) =>
  execFileSync("git", ["-c", "core.quotePath=false", ...args], { cwd: ROOT, encoding: "utf8" });

const docs = () =>
  [
    ...new Set(
      git("ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", "*.md")
        .split("\0")
        .filter((path) => path !== ""),
    ),
  ]
    .filter((path) => !EXCLUDED.some((pattern) => pattern.test(path)))
    .filter((path) => existsSync(join(ROOT, path)))
    .sort();

const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

const budgetOf = (path: string) =>
  BUDGETS[path] ?? CLASS_BUDGETS.find(([pattern]) => pattern.test(path))?.[1];

const frontmatterEnd = (lines: string[]) => (lines[0] === "---" ? lines.indexOf("---", 1) + 1 : 0);

const proseLines = (text: string): Line[] => {
  const prose: Line[] = [];

  text.split("\n").reduce((open, line, index) => {
    if (FENCE.test(line)) {
      return !open;
    }

    if (!open) {
      prose.push({ text: line, number: index + 1 });
    }

    return open;
  }, false);

  return prose;
};

const withoutCode = (text: string) => text.replace(INLINE_CODE, "code");

const slug = (heading: string) =>
  heading
    .replace(INLINE_CODE, "$2")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, "")
    .replace(/\s/g, "-");

const anchors = (text: string) => {
  const lines = proseLines(text).map((line) => line.text);
  const counts = new Map<string, number>();

  const headings = lines
    .map((line) => HEADING.exec(line)?.[1])
    .filter((heading) => heading !== undefined)
    .map((heading) => {
      const base = slug(heading);
      const seen = counts.get(base) ?? 0;

      counts.set(base, seen + 1);

      return seen === 0 ? base : `${base}-${seen}`;
    });

  const explicit = lines.flatMap((line) => [...line.matchAll(HTML_ANCHOR)].map((match) => match[1] ?? ""));

  return new Set([...headings, ...explicit]);
};

const links = (text: string) =>
  proseLines(text).flatMap((line) =>
    [...withoutCode(line.text).matchAll(LINK)].map((match) => ({
      target: match[1] ?? "",
      line: line.number,
    })),
  );

const brokenLink = (doc: string, target: string) => {
  if (EXTERNAL.test(target)) {
    return undefined;
  }

  const [rawPath = "", anchor] = target.split("#");
  const path = rawPath === "" ? doc : normalize(join(dirname(doc), decodeURIComponent(rawPath)));

  if (!existsSync(join(ROOT, path))) {
    return "no such file";
  }

  const checksAnchor = anchor !== undefined && anchor !== "" && path.endsWith(".md");

  if (
    checksAnchor &&
    statSync(join(ROOT, path)).isFile() &&
    !anchors(read(path)).has(decodeURIComponent(anchor))
  ) {
    return `no heading #${anchor} in ${path}`;
  }

  return undefined;
};

const repoPaths = (text: string) =>
  proseLines(text).flatMap((line) =>
    [...line.text.matchAll(INLINE_CODE)]
      .map((match) => match[2]?.trim() ?? "")
      .filter((token) => REPO_PATH.test(token) && !BUILT_PATH.test(token))
      .map((token) => ({ token, line: line.number })),
  );

describe("doc helpers", () => {
  it("slugs headings as GitHub does", () => {
    expect(slug("Files written")).toBe("files-written");
    expect(slug("Lifecycle and sweep")).toBe("lifecycle-and-sweep");
    expect(slug("Install, update and uninstall")).toBe("install-update-and-uninstall");
    expect(slug("The `pinata` command (host)")).toBe("the-pinata-command-host");
    expect(slug("A -- B")).toBe("a----b");
  });

  it("numbers repeated headings", () => {
    expect([...anchors("# A\n## A\n## B\n")]).toEqual(["a", "a-1", "b"]);
  });

  it("ignores headings, links and long lines inside code fences", () => {
    const text = "```\n# Not a heading\n[x](missing.md)\n```\n[y](here.md)";

    expect([...anchors(text)]).toEqual([]);
    expect(links(text)).toEqual([{ target: "here.md", line: 5 }]);
  });

  it("ignores links inside inline code", () => {
    expect(links("`[x](missing.md)` and [y](here.md#a)")).toEqual([{ target: "here.md#a", line: 1 }]);
  });

  it("takes only backticked repo paths that name one file", () => {
    const text =
      "`extensions/prune/index.ts` `extensions/<name>/index.ts` `launcher/*.mjs` `extensions/prune/` `launcher/dist/x.js` `index.ts`";

    expect(repoPaths(text).map((path) => path.token)).toEqual(["extensions/prune/index.ts"]);
  });
});

describe("docs", () => {
  const all = docs();

  it("has no STRUCTURE.md: the file tree is what ls is for", () => {
    expect(all.filter((path) => basename(path) === "STRUCTURE.md")).toEqual([]);
  });

  it("gives every doc a byte budget", () => {
    expect(
      all.filter((path) => budgetOf(path) === undefined),
      "Add the new doc to BUDGETS in test/docs.test.ts, or fold it into its unit's README.md or ARCHITECTURE.md.",
    ).toEqual([]);
  });

  it("keeps every doc within its byte budget", () => {
    const over = all
      .map((path) => ({ path, size: statSync(join(ROOT, path)).size, cap: budgetOf(path) ?? Infinity }))
      .filter((doc) => doc.size > doc.cap)
      .map((doc) => `${doc.path}: ${doc.size} bytes, cap ${doc.cap}`);

    expect(over, CUT_NOT_RAISE).toEqual([]);
  });

  it(`keeps prose lines within ${MAX_LINE} characters (skill frontmatter exempt: a skill's description must stay one YAML line)`, () => {
    const long = all.flatMap((path) => {
      const text = read(path);
      const skip = SKILL_FILE.test(path) ? frontmatterEnd(text.split("\n")) : 0;

      return proseLines(text)
        .filter((line) => line.number > skip && line.text.length > MAX_LINE)
        .map((line) => `${path}:${line.number} (${line.text.length} characters)`);
    });

    expect(long, "Split the sentence or the bullet; a table row this long wants a list.").toEqual([]);
  });

  it("resolves every relative link to a file and its anchor to a heading", () => {
    const broken = all.flatMap((path) =>
      links(read(path))
        .map((link) => ({ ...link, problem: brokenLink(path, link.target) }))
        .filter((link) => link.problem !== undefined)
        .map((link) => `${path}:${link.line} → ${link.target}: ${link.problem}`),
    );

    expect(broken).toEqual([]);
  });

  it("names only repo files that exist in backticked repo-root paths", () => {
    const missing = all.flatMap((path) =>
      repoPaths(read(path))
        .filter((found) => !existsSync(join(ROOT, found.token)))
        .map((found) => `${path}:${found.line} → ${found.token}`),
    );

    expect(missing).toEqual([]);
  });
});
