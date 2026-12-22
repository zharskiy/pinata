import { describe, expect, it } from "vitest";
import { isAuthLikeHeader, stateLayout } from "../../shared/index.ts";

describe("stateLayout", () => {
  it("keeps the lock names that older versions take for the same seed volume and MCP sign-in", () => {
    const layout = stateLayout("/state");

    expect(layout.seedLock("pinata-shared-abc")).toBe("/state/locks/seed-ffb4822a.lock");
    expect(layout.mcpLoginLock("https://mcp.example.test/")).toBe("/state/locks/mcp-login-365c4cb8.lock");
  });

  it("puts only the rendered files and the trust bundle under vm/, the one dir the VM shares", () => {
    const layout = stateLayout("/state");
    const inVm = (path: string) => path.startsWith("/state/vm/");
    const flat = (value: unknown): string[] =>
      typeof value === "string"
        ? [value]
        : typeof value === "object" && value !== null
          ? Object.values(value).flatMap(flat)
          : [];
    const hidden = [...flat(layout), ...flat(layout.repo("r1"))].filter(inVm);

    expect(layout.vm).toBe("/state/vm");
    expect(hidden).toEqual(["/state/vm/agent"]);
  });
});

describe("isAuthLikeHeader", () => {
  it("covers authorization and secret-looking names but not the proxy credential", () => {
    expect(isAuthLikeHeader("Authorization")).toBe(true);
    expect(isAuthLikeHeader("x-api-key")).toBe(true);
    expect(isAuthLikeHeader("X-Auth-Token")).toBe(true);
    expect(isAuthLikeHeader("proxy-authorization")).toBe(false);
    expect(isAuthLikeHeader("content-type")).toBe(false);
  });
});
