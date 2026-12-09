import { describe, expect, it, vi } from "vitest";
import { writeToSession } from "../runtime/session-write.ts";

vi.mock("node:fs", async (original) => ({
  ...(await original<typeof import("node:fs")>()),
  statSync: () => {
    throw Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" });
  },
}));

describe("session writes", () => {
  it("takes a session folder whose check fails as unreachable after a missing-file error", () => {
    const warnings: string[] = [];
    const failing = () => {
      throw Object.assign(new Error("ENOENT: no such file or directory"), { code: "ENOENT" });
    };

    expect(writeToSession(failing, "/stale-share/s1.jsonl", (text) => warnings.push(text))).toBe(false);
    expect(warnings).toEqual([
      "The session folder /stale-share is no longer reachable, so nothing in this session is being saved from now on. Exit and start pi again.",
    ]);
  });
});
