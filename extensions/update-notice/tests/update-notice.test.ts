import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createFakeHost, useTempDirs } from "../../../test/framework/index.ts";
import { createUpdateNotice } from "../api/plugin.ts";

const temp = useTempDirs();

const CHANGELOG = { id: "2026-11-20", markdown: "- new pinata" };

const setup = (notice: unknown, mode: "tui" | "print" = "tui") => {
  const agentDir = temp.make();
  const host = createFakeHost({ mode, agentDir });

  vi.stubEnv("PINATA_SESSION_NOTICE", typeof notice === "string" ? notice : JSON.stringify(notice));

  createUpdateNotice(host);

  return { host, seenFile: join(agentDir, "pi-update-notice.json") };
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("update-notice", () => {
  it("shows nothing for an empty or absent variable", () => {
    const empty = setup("");

    empty.host.start();

    const absent = setup("");

    vi.stubEnv("PINATA_SESSION_NOTICE", undefined);

    absent.host.start();

    expect([...empty.host.banners, ...absent.host.banners]).toEqual([]);
    expect(empty.host.editorNotices.size + absent.host.editorNotices.size).toBe(0);
  });

  it("shows an available update as a warning block, with or without a message", () => {
    const told = setup({ status: "available", message: "Run `update.sh`." });

    told.host.start();

    const bare = setup({ status: "available" });

    bare.host.start();

    expect(told.host.banners).toEqual([
      { tone: "warning", title: "Update Available", markdown: "Run `update.sh`." },
    ]);
    expect(bare.host.banners).toEqual([{ tone: "warning", title: "Update Available", markdown: undefined }]);
    expect(told.host.editorNotices.size).toBe(0);
  });

  it("sets the required line at every start and shows the block only at startup", () => {
    const { host } = setup({ status: "required", message: "Run it." });

    host.start();

    host.start({ reason: "new" });

    host.start({ reason: "reload" });

    expect(host.banners).toEqual([{ tone: "warning", title: "Update Required", markdown: "Run it." }]);
    expect(host.editorNotices.get("update-notice")).toBe("Update required: Run it.");
  });

  it("puts only the first line of a multi-line message in the required line", () => {
    const { host } = setup({ status: "required", message: "Run it.\n\n- a\n- b" });

    host.start();

    expect(host.editorNotices.get("update-notice")).toBe("Update required: Run it.");
  });

  it("shows the changelog once, then stores its id", () => {
    const first = setup({ status: "current", changelog: CHANGELOG });

    first.host.start();

    expect(first.host.banners).toEqual([
      { tone: "plain", title: "Team Changelog", markdown: "- new pinata" },
    ]);
    expect(JSON.parse(readFileSync(first.seenFile, "utf8"))).toEqual({ changelogSeen: "2026-11-20" });
  });

  it("shows nothing for a changelog whose id is stored", () => {
    const { host, seenFile } = setup({ status: "current", changelog: { ...CHANGELOG, title: "Acme" } });

    writeFileSync(seenFile, JSON.stringify({ changelogSeen: "2026-11-20" }));

    host.start();

    expect(host.banners).toEqual([]);
  });

  it("treats a stored changelogSeen that is not a string as unseen", () => {
    const { host, seenFile } = setup({ status: "current", changelog: { ...CHANGELOG, title: "Acme" } });

    writeFileSync(seenFile, JSON.stringify({ changelogSeen: 7 }));

    host.start();

    expect(host.banners).toEqual([{ tone: "plain", title: "Acme", markdown: "- new pinata" }]);
  });

  it("shows nothing outside the terminal", () => {
    const { host } = setup({ status: "required", changelog: CHANGELOG }, "print");

    host.start();

    expect(host.banners).toEqual([]);
    expect(host.editorNotices.size).toBe(0);
  });

  it("shows nothing for a malformed variable and does not throw", () => {
    const hosts = ["{", "null", '"required"', '{"status":1}'].map((text) => {
      const { host } = setup(text);

      host.start();

      return host;
    });

    expect(hosts.flatMap((host) => host.banners)).toEqual([]);
  });
});
