import { describe, expect, it } from "vitest";
import { isSecretName } from "../../shared/index.ts";

describe("isSecretName", () => {
  it("flags names that look like secrets in any case", () => {
    expect(isSecretName("GATEWAY_API_KEY")).toBe(true);
    expect(isSecretName("session_token")).toBe(true);
    expect(isSecretName("TERM")).toBe(false);
  });
});
