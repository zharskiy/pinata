import { describe, expect, it } from "vitest";
import type { KeyPress } from "../../../../../platform/pi-adapter/index.ts";
import { flushMicrotasks, key } from "../../../../../test/framework/index.ts";
import { agentDefinitionsPlugin } from "../../../api/plugins/agent-definitions.ts";
import { agentRegistryPlugin } from "../../../api/plugins/agent-registry.ts";
import { agentSetupPlugin } from "../../../api/plugins/agent-setup.ts";
import { agentViewPlugin } from "../../../api/plugins/agent-view.ts";
import { plugins } from "../../../api/plugins.ts";
import { createHarness } from "../../support/subagents-harness.ts";

const digit = (char: string): KeyPress => ({ name: "other", char });

const setup = () =>
  createHarness([agentRegistryPlugin, agentDefinitionsPlugin, agentSetupPlugin, agentViewPlugin]);

describe("/agents menu", () => {
  it("lists the five entries and opens the setup form on 2", async () => {
    const { host, runtime } = setup();

    runtime.skills = ["docs"];

    const setupRun = host.runCommand("agents");
    const entries = host
      .form()
      .render(160)
      .flatMap((line) => /\d\. (\S+)/.exec(line)?.[1] ?? []);

    expect(entries).toEqual(["view", "setup", "suggest", "reset-models", "reset-skills"]);
    host.form().press(digit("2"));
    await flushMicrotasks();

    expect(host.forms).toHaveLength(2);

    host.form().press(key("escape"));
    await setupRun;

    expect(host.hidden).toEqual([]);
    expect(host.overlays).toHaveLength(0);
  });

  it("opens the list directly when agent-setup is disabled", async () => {
    const harness = createHarness(plugins, { overrides: { disabledPlugins: ["agent-setup"] } });

    await harness.host.runCommand("agents");

    expect(harness.host.forms).toHaveLength(0);
    expect(harness.host.overlays).toHaveLength(1);
  });

  it("refuses arguments after a setup word and opens no form", async () => {
    const { host } = setup();

    await host.runCommand("agents", "setup model=x");

    expect(host.forms).toHaveLength(0);
    expect(host.notices).toEqual([
      { message: "pi-subagents: /agents setup takes no arguments; run it alone", level: "error" },
    ]);
  });

  it("opens the list with /agents view and with ← on an empty prompt, without a menu", async () => {
    const { host } = setup();

    await host.runCommand("agents", "view");

    expect(host.overlays).toHaveLength(1);
    expect(host.pressEmptyLeft()).toBe(true);
    expect(host.overlays).toHaveLength(2);
    expect(host.forms).toHaveLength(0);
  });
});
