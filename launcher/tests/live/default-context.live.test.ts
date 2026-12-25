import { dirname } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type LlmFixture, startLlmFixture } from "./fixtures/llm-fixture.ts";
import { FIXTURE_HOSTS } from "./harness/names.ts";
import { createLiveSandbox, type LiveSandbox, liveEnabled } from "./harness/sandbox.ts";
import {
  fixtureConfig,
  MODEL_ARGS,
  providerModels,
  providerSettings,
  randomSecret,
} from "./harness/scenario.ts";

describe.skipIf(!liveEnabled)("default AGENTS.md in a sandbox without a user context file (live)", () => {
  const apiKey = randomSecret("fixture-provider-key");
  const requests: string[] = [];
  const state: { sandbox?: LiveSandbox; llm?: LlmFixture } = {};

  beforeAll(async () => {
    const sandbox = await createLiveSandbox("default-context");

    state.sandbox = sandbox;

    state.llm = await startLlmFixture(sandbox.certificate, apiKey, (request) => {
      requests.push(JSON.stringify(request));

      return { text: "ok" };
    });

    await sandbox.writeAgentFile("models.json", providerModels(state.llm.baseUrl(FIXTURE_HOSTS.llm), apiKey));

    await sandbox.writeAgentFile("settings.json", providerSettings());

    await sandbox.writeUserConfig(fixtureConfig(sandbox));
  }, 600_000);

  afterAll(async () => {
    await state.llm?.close();

    await state.sandbox?.cleanup();
  }, 120_000);

  it("sends the model the default text naming the workspace root", async () => {
    const sandbox = state.sandbox as LiveSandbox;
    const result = await sandbox.pi(["-p", "hi", ...MODEL_ARGS]).done;
    const sent = requests.join("\n");

    expect(result.code).toBe(0);

    expect(sent).toContain(`workspace folder \`${dirname(sandbox.repo)}\``);
  });
});
