import { describe, expect, it } from "vitest";
import { createManagedExtension } from "../../../platform/extension-manager/index.ts";
import type { Plugin } from "../../../platform/shared/index.ts";
import { createFakeAgentRuntime, createFakeHost, startExtension } from "../index.ts";

type Settings = { label: string };

const recorder = (seen: string[]): Plugin<never, unknown, Settings> => ({
  id: "recorder",
  enable: ({ host, settings, paths }) => {
    host.onSessionStart(() => {
      seen.push(`${settings.label} ${paths.root} ${paths.agentDir}`);
    });

    return () => {
      throw new Error("disable failed");
    };
  },
});

describe("startExtension", () => {
  it("boots a managed extension with settings overrides and captures its errors", async () => {
    const seen: string[] = [];
    const extension = createManagedExtension({
      namespace: "pi-harness",
      root: "/ext/harness",
      plugins: [recorder(seen)],
      settings: { defaults: () => ({ label: "default" }), schema: {}, file: "pi-harness.json" },
      onError: () => {
        throw new Error("the harness replaces onError");
      },
    });
    const harness = startExtension({
      extension,
      settings: { label: "override" },
      runtime: createFakeAgentRuntime(),
      host: createFakeHost({ agentDir: "/agent" }),
    });

    expect(seen).toEqual(["override /ext/harness /agent"]);

    await harness.host.shutdown();

    expect(harness.errors).toHaveLength(1);
  });
});
