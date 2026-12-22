import { describe, expect, it } from "vitest";
import { jsonPointerValue } from "../../shared/index.ts";

describe("jsonPointerValue", () => {
  const models = JSON.stringify({
    providers: {
      corp: {
        models: [
          { id: "first", headers: { "x-api-key": "one" } },
          { id: "a/b", headers: { "x-api-key": "two" } },
        ],
      },
    },
  });

  it("picks an array element by a field, whatever its position", () => {
    expect(jsonPointerValue(models, "/providers/corp/models/[id=a~1b]/headers/x-api-key")).toBe("two");
    expect(jsonPointerValue(models, "/providers/corp/models/[id=gone]/headers/x-api-key")).toBeUndefined();
    expect(jsonPointerValue("not json", "/a")).toBeUndefined();
  });

  it("reads a secret from a file with a BOM and comments", () => {
    expect(jsonPointerValue('﻿{ // note\n "a": "http://x", }', "/a")).toBe("http://x");
  });
});
