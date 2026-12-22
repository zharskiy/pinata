import { describe, expect, it } from "vitest";
import { bytesText, outcomeText, removedText } from "../ui/prune-report.ts";

describe("bytesText", () => {
  it.each([
    [1000, "1.0 kB"],
    [999_950, "1.0 MB"],
  ])("formats %d as %s", (bytes, text) => {
    expect(bytesText(bytes)).toBe(text);
  });
});

describe("removedText", () => {
  it("adds the freed bytes", () => {
    expect(removedText({ sessions: 2, runs: 1, handoffs: 0, bytes: 12_400_000 }, 30)).toBe(
      "pi-prune: removed 2 sessions, 1 agent run older than 30 days, 12.4 MB freed",
    );
  });
});

describe("outcomeText", () => {
  const expected = { sessions: 3, runs: 0, handoffs: 1, bytes: 0 };

  it.each([
    [
      { sessions: 1, runs: 0, handoffs: 0, bytes: 0 },
      "pi-prune: removed 1 session older than 60 days, the rest changed since the scan and was kept",
    ],
    [
      { sessions: 0, runs: 0, handoffs: 0, bytes: 0 },
      "pi-prune: nothing removed, the sessions changed since the scan",
    ],
  ])("tells %o as %s", (removed, text) => {
    expect(outcomeText(removed, expected, 60)).toBe(text);
  });
});
