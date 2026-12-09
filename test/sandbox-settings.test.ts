import { existsSync, mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CONTAINER_SETTINGS,
  fixedSettings,
  launchSettings,
  NOTICE_STATUSES,
  noticeSettings,
  withReferences,
} from "../launcher/sandbox-contract/index.ts";
import {
  createFakeAgentRuntime,
  createFakeHost,
  startExtension,
  usePrivateTmpdir,
  useTempDirs,
} from "../pi-extensions/test/framework/index.ts";

usePrivateTmpdir();

const KIT_SET: Readonly<Record<string, string>> = JSON.parse(
  readFileSync(join(import.meta.dirname, "..", "examples", "company", "config.fragment.json"), "utf8"),
).env.set;

const SANDBOXED = { ...fixedSettings(KIT_SET), ...withReferences(KIT_SET, CONTAINER_SETTINGS) };

const kitNotice = (notice: string) => withReferences(KIT_SET, noticeSettings(notice));

const temp = useTempDirs();

type NoticeStatus = (typeof NOTICE_STATUSES)[number];

const stub = (settings: Readonly<Record<string, string>>) => {
  Object.entries(settings).forEach(([name, value]) => {
    vi.stubEnv(name, value);
  });
};

const freshHost = () => {
  const root = temp.make("pi-sandbox-settings-");
  const agentDir = join(root, "agent");
  const cwd = join(root, "project");

  mkdirSync(agentDir, { recursive: true });
  mkdirSync(cwd, { recursive: true });

  return createFakeHost({ mode: "tui", agentDir, cwd, projectTrusted: true });
};

const started = async (folder: string, host = freshHost()) => {
  vi.resetModules();

  const { default: extension } = await import(`../pi-extensions/extensions/${folder}/index.ts`);

  startExtension({ extension, runtime: createFakeAgentRuntime(), host });

  return host;
};

const sessionIn = (folder: string) => {
  const file = join(folder, "current.jsonl");

  mkdirSync(folder, { recursive: true });
  writeFileSync(file, "");

  return file;
};

const DAY_MS = 86_400_000;

const oldSessionIn = (folder: string) => {
  const file = join(folder, "old.jsonl");
  const then = new Date(Date.now() - 400 * DAY_MS);

  writeFileSync(file, `${JSON.stringify({ type: "session", version: 3, id: "old", cwd: "/x" })}\n`);
  utimesSync(file, then, then);

  return file;
};

const errorsOf = (host: ReturnType<typeof freshHost>) =>
  host.notices.filter((notice) => notice.level === "error").map((notice) => notice.message);

beforeEach(() => {
  vi.stubEnv("HOME", temp.make("pi-sandbox-home-"));
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("prune under the sandbox contract's settings", () => {
  it("sweeps the session folder pi is handed, keeps the open session and leaves no marker", async () => {
    const sessions = temp.make("pi-sandbox-sessions-");
    const host = freshHost();
    const open = sessionIn(sessions);
    const old = oldSessionIn(sessions);

    host.info = { ...host.info, file: open };
    stub({ ...SANDBOXED, ...launchSettings("launch-a"), PI_CODING_AGENT_SESSION_DIR: sessions });

    await started("prune", host);

    await vi.waitFor(() => expect(existsSync(old)).toBe(false));

    expect(readdirSync(sessions)).toEqual(["current.jsonl"]);
    expect(readdirSync(host.info.agentDir)).toEqual([]);
  });
});

describe("subagents under the company kit's sandbox settings", () => {
  it("refuses a user agent only with the settings", async () => {
    const host = await started("subagents");

    await host.runCommand("agents", "create reviewer-sql");

    stub(SANDBOXED);

    const sandboxed = await started("subagents");

    await sandboxed.runCommand("agents", "create reviewer-sql");

    expect(errorsOf(host)).toEqual([]);
    expect(errorsOf(sandboxed)).toEqual([
      "pi-subagents: user agents are read-only here; use /agents create <name> project",
    ]);
  });
});

describe("mcp-import under the company kit's sandbox settings", () => {
  it("writes the user mcp.json only without the settings", async () => {
    writeFileSync(
      join(process.env.HOME ?? "", ".claude.json"),
      JSON.stringify({ mcpServers: { github: { command: "gh" } } }),
    );

    const host = await started("mcp-import");

    await host.runCommand("mcp-import", "claude apply");

    stub(SANDBOXED);

    const sandboxed = await started("mcp-import");

    await sandboxed.runCommand("mcp-import", "claude apply");

    expect(existsSync(join(host.info.agentDir, "mcp.json"))).toBe(true);
    expect(existsSync(join(sandboxed.info.agentDir, "mcp.json"))).toBe(false);
    expect(errorsOf(sandboxed)).toEqual([
      "pi-mcp-import: user scope is read-only here; use /mcp-import <claude|cursor|codex> project.",
    ]);
  });
});

const NOTICE_SHOWN: Readonly<Record<NoticeStatus, { banners: unknown[]; notice?: string }>> = {
  current: { banners: [] },
  available: { banners: [{ tone: "warning", title: "Update Available", markdown: "m" }] },
  required: {
    banners: [{ tone: "warning", title: "Update Required", markdown: "m" }],
    notice: "Update required: m",
  },
};

describe("update-notice under the company kit's mapping of the sandbox contract's notice", () => {
  it("knows what each status of the contract shows", () => {
    expect(Object.keys(NOTICE_SHOWN)).toEqual([...NOTICE_STATUSES]);
  });

  it.each(NOTICE_STATUSES)("shows the %s status", async (status) => {
    stub(kitNotice(JSON.stringify({ status, message: "m" })));

    const host = await started("update-notice");

    expect({ banners: host.banners, notice: host.editorNotices.get("update-notice") }).toEqual(
      NOTICE_SHOWN[status],
    );
  });

  it("shows a changelog under its title", async () => {
    stub(
      kitNotice(
        JSON.stringify({ status: "current", changelog: { id: "c1", markdown: "- new", title: "Team News" } }),
      ),
    );

    const host = await started("update-notice");

    expect(host.banners).toEqual([{ tone: "plain", title: "Team News", markdown: "- new" }]);
  });
});
