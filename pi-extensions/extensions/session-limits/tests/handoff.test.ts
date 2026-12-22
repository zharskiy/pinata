import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { SessionInfo } from "../../../platform/pi-adapter/index.ts";
import { HANDOFF_SECTIONS, handoffDocument } from "../../../test/framework/index.ts";
import { handoffPath, userPrompts, validateMainHandoff } from "../core/handoff.ts";

const info = (patch: Partial<SessionInfo>): SessionInfo => ({
  id: "s1",
  created: false,
  reason: "startup",
  cwd: "/project",
  agentDir: "/agent",
  projectTrusted: false,
  subscription: false,
  mode: "tui",
  ...patch,
});

describe("handoffPath", () => {
  it("sits under the OS temp dir, named after the session id", () => {
    expect(handoffPath(info({ file: "/sessions/main.jsonl" }))).toBe(
      join(tmpdir(), "pi-handoff", "s1", "main-handoff.md"),
    );
  });
});

describe("validateMainHandoff", () => {
  it("accepts a known status, also when bold and capitalised", () => {
    expect(validateMainHandoff(handoffDocument(HANDOFF_SECTIONS))).toEqual({ ok: true, status: "partial" });
    expect(validateMainHandoff(handoffDocument({ ...HANDOFF_SECTIONS, Status: "**Done**" }))).toEqual({
      ok: true,
      status: "done",
    });
  });

  it("rejects an unknown status", () => {
    expect(validateMainHandoff(handoffDocument({ ...HANDOFF_SECTIONS, Status: "almost" }))).toEqual({
      ok: false,
      errors: ["Status must be one of done, partial, blocked"],
    });
  });
});

describe("userPrompts", () => {
  const image = { data: "aW1n", mimeType: "image/png" };

  it("joins plain messages into one prompt, in order, with every image", () => {
    expect(
      userPrompts([
        { text: " a ", images: [image] },
        { text: "", images: [image] },
        { text: "b", images: [] },
      ]),
    ).toEqual([{ text: "a\n\nb", images: [image, image] }]);
  });

  it("keeps a slash command as a prompt of its own so pi still expands it", () => {
    const prompts = userPrompts([
      { text: "a", images: [] },
      { text: "/review x", images: [] },
      { text: "b", images: [] },
      { text: "c", images: [] },
    ]);

    expect(prompts.map((prompt) => prompt.text)).toEqual(["a", "/review x", "b\n\nc"]);
  });

  it("keeps an images-only message after a slash command as a prompt of its own", () => {
    expect(
      userPrompts([
        { text: "/review x", images: [] },
        { text: "", images: [image] },
      ]),
    ).toEqual([
      { text: "/review x", images: [] },
      { text: "", images: [image] },
    ]);
  });

  it("sends a slash command typed after spaces from its slash, so pi expands it", () => {
    expect(userPrompts([{ text: "  /review x", images: [] }])).toEqual([{ text: "/review x", images: [] }]);
  });
});
