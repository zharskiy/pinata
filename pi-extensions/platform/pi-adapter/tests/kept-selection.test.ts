import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fauxProvider } from "@earendil-works/pi-ai";
import type * as pi from "@earendil-works/pi-coding-agent";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useTempDirs } from "../../../test/framework/index.ts";
import { startPiRuntime } from "../../../test/framework/pi/index.ts";
import { createPiHost } from "../runtime/host.ts";
import type { ThinkingLevel } from "../types/model.ts";

const temp = useTempDirs();

const SEED = { customType: "handoff-seed", text: "carry on" };

const flush = () => new Promise((resolve) => setImmediate(resolve));

const startHandoffRuntime = async (settings: object = {}) => {
  const dir = temp.make("pi-kept-selection-");

  const faux = fauxProvider({
    provider: "acme",
    models: [
      { id: "small", reasoning: true },
      { id: "large", reasoning: true },
    ],
  });
  const locked = fauxProvider({ provider: "vault", models: [{ id: "sealed", reasoning: true }] });
  const warnings: string[] = [];
  const reported: string[] = [];
  const pending: Promise<unknown>[] = [];

  const handoff: pi.ExtensionFactory = (api) => {
    const host = createPiHost(api, { tools: new Map() });

    host.registerCommand("handoff", {
      description: "hand off",
      run: async (args, control) => {
        const words = args.split(" ");

        await control.newSession({
          keepSelection: words.includes("keep"),
          continueWithSeed: words.includes("continue"),
          fill: () => ({ seed: SEED }),
        });
      },
    });
  };

  const bystander: pi.ExtensionFactory = (api) => {
    createPiHost(api, { tools: new Map() });
  };

  const chooser: pi.ExtensionFactory = (api) => {
    const host = createPiHost(api, { tools: new Map() });

    host.onModelSelect(async (ref) => {
      const save = host.saveDefaultModel(ref);

      reported.push(`model ${ref}`);
      pending.push(save);
      await save;
    });
    host.onThinkingSelect(async (level) => {
      const save = host.saveDefaultThinkingLevel(level);

      reported.push(`thinking ${level}`);
      pending.push(save);
      await save;
    });
  };

  const { runtime, settingsManager, modelRuntime } = await startPiRuntime({
    dir,
    providers: [faux, locked],
    settings: { defaultProvider: "acme", defaultModel: "small", defaultThinkingLevel: "low", ...settings },
    factories: { handoff, bystander, chooser },
    ui: {
      notify: (message, level) => {
        warnings.push(`${level}: ${message}`);
      },
    },
  });

  const select = async (model: pi.ExtensionContext["model"], thinking: ThinkingLevel) => {
    await runtime.session.setModel(model as never);
    runtime.session.setThinkingLevel(thinking);
  };

  const selection = () => ({
    model: `${runtime.session.model?.provider}/${runtime.session.model?.id}`,
    thinking: runtime.session.thinkingLevel,
  });

  const defaults = () => ({
    model: `${settingsManager.getDefaultProvider()}/${settingsManager.getDefaultModel()}`,
    thinking: settingsManager.getDefaultThinkingLevel(),
  });

  const saved = () => {
    const file = join(dir, "settings.json");

    return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  };

  const drain = async () => {
    await flush();
    await Promise.all(pending.splice(0));
  };

  const handOffFromSaved = async (
    start: () => Promise<unknown> = () => runtime.session.prompt("/handoff keep"),
  ) => {
    await drain();

    const before = saved();

    reported.length = 0;
    await start();
    await drain();

    return before;
  };

  const seeded = () =>
    runtime.session.sessionManager
      .getEntries()
      .some((entry) => entry.type === "custom_message" && entry.customType === SEED.customType);

  const modelAtSeed = () => {
    const entries = runtime.session.sessionManager.getEntries();
    const seedAt = entries.findIndex(
      (entry) => entry.type === "custom_message" && entry.customType === SEED.customType,
    );
    const change = entries.slice(0, seedAt).findLast((entry) => entry.type === "model_change");

    return change?.type === "model_change" ? `${change.provider}/${change.modelId}` : undefined;
  };

  return {
    runtime,
    faux,
    locked,
    modelRuntime,
    warnings,
    reported,
    select,
    selection,
    defaults,
    saved,
    drain,
    handOffFromSaved,
    seeded,
    modelAtSeed,
  };
};

describe("keeping the model and thinking level across a handoff", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("starts the new session on the previous model and thinking level and leaves the defaults alone", async () => {
    const handoff = await startHandoffRuntime();

    await handoff.select(handoff.faux.getModel("large"), "high");
    await handoff.runtime.session.prompt("/handoff keep");

    expect(handoff.selection()).toEqual({ model: "acme/large", thinking: "high" });
    expect(handoff.defaults()).toEqual({ model: "acme/small", thinking: "low" });
    expect(handoff.modelAtSeed()).toBe("acme/large");
    expect(handoff.warnings).toEqual([]);

    await handoff.runtime.dispose();
  });

  it("reports and saves nothing while the handoff restores a thinking level that differs from the reset one", async () => {
    const handoff = await startHandoffRuntime({ modelThinkingLevels: { "acme/large": "medium" } });

    await handoff.select(handoff.faux.getModel("large"), "high");

    const before = await handoff.handOffFromSaved();

    expect(handoff.selection()).toEqual({ model: "acme/large", thinking: "high" });
    expect(handoff.reported).toEqual([]);
    expect(handoff.saved()).toEqual(before);

    handoff.runtime.session.setThinkingLevel("minimal");
    await handoff.drain();

    expect(handoff.reported).toEqual(["thinking minimal"]);
    expect(handoff.saved()).toMatchObject({ defaultThinkingLevel: "minimal" });

    await handoff.select(handoff.faux.getModel("small"), "medium");
    await handoff.drain();

    expect(handoff.reported).toEqual(["thinking minimal", "model acme/small", "thinking medium"]);
    expect(handoff.saved()).toMatchObject({
      defaultProvider: "acme",
      defaultModel: "small",
      defaultThinkingLevel: "medium",
    });

    await handoff.runtime.dispose();
  });

  it("reports and saves nothing while the handoff restores a thinking level equal to the reset one", async () => {
    const handoff = await startHandoffRuntime({ modelThinkingLevels: { "acme/large": "medium" } });

    await handoff.select(handoff.faux.getModel("large"), "medium");

    const before = await handoff.handOffFromSaved();

    expect(handoff.selection()).toEqual({ model: "acme/large", thinking: "medium" });
    expect(handoff.reported).toEqual([]);
    expect(handoff.saved()).toEqual(before);

    await handoff.runtime.session.setModel(handoff.faux.getModel("small") as never);
    await handoff.drain();

    expect(handoff.reported).toEqual(["model acme/small"]);
    expect(handoff.saved()).toMatchObject({ defaultProvider: "acme", defaultModel: "small" });

    await handoff.runtime.dispose();
  });

  it("passes a switch back to the restored model once the user has moved away from it", async () => {
    const handoff = await startHandoffRuntime();

    await handoff.select(handoff.faux.getModel("large"), "high");
    await handoff.handOffFromSaved();
    await handoff.runtime.session.setModel(handoff.faux.getModel("small") as never);
    await handoff.runtime.session.setModel(handoff.faux.getModel("large") as never);
    await handoff.drain();

    expect(handoff.reported).toEqual(["model acme/small", "model acme/large"]);
    expect(handoff.saved()).toMatchObject({ defaultProvider: "acme", defaultModel: "large" });

    await handoff.runtime.dispose();
  });

  it("starts the new session on the defaults when not asked to keep the selection", async () => {
    const handoff = await startHandoffRuntime();

    await handoff.select(handoff.faux.getModel("large"), "high");
    await handoff.runtime.session.prompt("/handoff");

    expect(handoff.selection()).toEqual({ model: "acme/small", thinking: "low" });
    expect(handoff.seeded()).toBe(true);

    await handoff.runtime.dispose();
  });

  it("keeps the defaults and warns when the previous model has lost its credentials", async () => {
    const handoff = await startHandoffRuntime();

    await handoff.select(handoff.locked.getModel("sealed"), "high");
    handoff.modelRuntime.registerNativeProvider({ ...handoff.locked.provider, auth: {} });
    await handoff.runtime.session.prompt("/handoff keep");

    expect(handoff.selection()).toEqual({ model: "acme/small", thinking: "low" });
    expect(handoff.warnings).toEqual([
      "warning: Could not keep vault/sealed after the handoff; the new session uses acme/small.",
    ]);
    expect(handoff.seeded()).toBe(true);

    await handoff.runtime.dispose();
  });
});
