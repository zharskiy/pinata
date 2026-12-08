import { describe, expect, it } from "vitest";
import { commandSecret } from "../../proxy/secrets/command.ts";
import { createFakeRunner } from "../support/fake-runner.ts";

describe("commandSecret", () => {
  it("runs the command in its own process group so a timeout kills its whole pipeline", async () => {
    const fake = createFakeRunner(() => ({ stdout: "token" }));

    await commandSecret({
      key: "rule",
      kind: "command",
      argv: ["sh", "-c", "true"],
      runner: fake.runner,
      now: Date.now,
    });

    expect(fake.calls.map((call) => call.options)).toEqual([{ timeoutMs: 30_000, ownGroup: true }]);
  });
});
