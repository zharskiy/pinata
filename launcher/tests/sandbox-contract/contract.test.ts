import { describe, expect, it } from "vitest";
import {
  CONTAINER_SETTINGS,
  fixedSettings,
  launchSettings,
  noticeSettings,
  withReferences,
} from "../../sandbox-contract/index.ts";

const SET = {
  CI: "1",
  NOTICE: "$PINATA_SESSION_NOTICE",
  LAUNCH: "$PINATA_LAUNCH_ID",
  INSIDE: "$PINATA",
  TEXT: "x $PINATA_LAUNCH_ID",
};

describe("env.set references", () => {
  it("keeps only the literal values for the container", () => {
    expect(fixedSettings(SET)).toEqual({ CI: "1", TEXT: "x $PINATA_LAUNCH_ID" });
  });

  it("copies each referenced variable where pinata sets it, and nothing else", () => {
    expect(withReferences(SET, noticeSettings("n"))).toEqual({ ...noticeSettings("n"), NOTICE: "n" });
    expect(withReferences(SET, launchSettings("id"))).toEqual({ ...launchSettings("id"), LAUNCH: "id" });
    expect(withReferences(SET, CONTAINER_SETTINGS)).toEqual({ ...CONTAINER_SETTINGS, INSIDE: "1" });
    expect(withReferences({}, noticeSettings("n"))).toEqual(noticeSettings("n"));
  });
});
