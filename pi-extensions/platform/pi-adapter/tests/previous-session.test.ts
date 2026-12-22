import { stripVTControlCharacters } from "node:util";
import { fauxAssistantMessage, fauxProvider, fauxText } from "@earendil-works/pi-ai";
import type * as pi from "@earendil-works/pi-coding-agent";
import { describe, expect, it } from "vitest";
import { useTempDirs } from "../../../test/framework/index.ts";
import {
  initPiRenderTheme,
  piKeyHints,
  plainPiTheme,
  startPiRuntime,
} from "../../../test/framework/pi/index.ts";
import { createPiHost } from "../runtime/host.ts";

initPiRenderTheme();

const temp = useTempDirs();

const SEED = { customType: "handoff-seed", text: "carry on from the handoff" };

const PREVIOUS = "pi-adapter:previous-session";

const startRuntime = async () => {
  const dir = temp.make("pi-previous-session-");

  const faux = fauxProvider({ provider: "acme", models: [{ id: "small" }] });
  const requests: unknown[] = [];

  const reply = (text: string) => (context: unknown) => {
    requests.push(structuredClone(context));

    return fauxAssistantMessage(fauxText(text));
  };

  faux.setResponses(["first", "second", "third", "fourth"].map((turn) => reply(`${turn} answer`)));

  const handoff: pi.ExtensionFactory = (api) => {
    const host = createPiHost(api, { tools: new Map() });

    host.registerCommand("handoff", {
      description: "hand off",
      run: async (args, control) => {
        await control.newSession({
          parentSession: host.session().file,
          showPrevious: args === "" ? undefined : {},
          fill: () => ({ seed: SEED }),
        });
      },
    });
  };

  const { runtime } = await startPiRuntime({
    dir,
    providers: [faux],
    settings: { defaultProvider: "acme", defaultModel: "small" },
    factories: { handoff },
    persisted: true,
  });

  const previousEntry = () =>
    runtime.session.sessionManager
      .getEntries()
      .find((entry): entry is pi.CustomEntry => entry.type === "custom" && entry.customType === PREVIOUS);

  const draw = (entry: pi.CustomEntry | undefined) => {
    const renderer = runtime.session.extensionRunner.getEntryRenderer(PREVIOUS);
    const drawn = entry && renderer?.(entry, { expanded: false, ...piKeyHints }, plainPiTheme);

    return stripVTControlCharacters(drawn?.render(100).join("\n") ?? "");
  };

  const normalized = (request: unknown) =>
    JSON.parse(
      JSON.stringify(request, (key, value) =>
        ["timestamp", "api", "durationMs"].includes(key) ? undefined : value,
      ).replaceAll(dir, "<dir>"),
    );

  return { runtime, requests, previousEntry, draw, normalized };
};

const handOff = async (args: string) => {
  const session = await startRuntime();

  await session.runtime.session.prompt("first question");
  await session.runtime.session.prompt(`/handoff ${args}`);
  await session.runtime.session.prompt("second question");

  return session;
};

describe("showing the previous session after a handoff", () => {
  it("sends the model exactly what it gets without the previous session shown", async () => {
    const shown = await handOff("show");
    const hidden = await handOff("");
    const request = shown.requests.at(-1);

    expect(shown.requests).toHaveLength(2);
    expect(shown.normalized(request)).toEqual(hidden.normalized(hidden.requests.at(-1)));
    expect(JSON.stringify(request)).toContain(SEED.text);
    expect(JSON.stringify(request)).toContain("second question");
    expect(shown.previousEntry()).toBeDefined();
    expect(hidden.previousEntry()).toBeUndefined();

    await shown.runtime.dispose();
    await hidden.runtime.dispose();
  });

  it("keeps the model's requests the same on a later turn and after resuming the new session", async () => {
    const resumed = async (args: string) => {
      const session = await handOff(args);
      const file = session.runtime.session.sessionManager.getSessionFile() ?? "";

      await session.runtime.session.prompt("third question");
      await session.runtime.newSession();
      await session.runtime.switchSession(file);
      await session.runtime.session.prompt("fourth question");

      return session;
    };

    const shown = await resumed("show");
    const hidden = await resumed("");
    const requests = shown.requests.slice(-2);

    expect(shown.requests).toHaveLength(4);
    expect(requests.map(shown.normalized)).toEqual(hidden.requests.slice(-2).map(hidden.normalized));
    expect(JSON.stringify(requests.at(-1))).toContain("third answer");
    expect(JSON.stringify(requests)).toContain("fourth question");
    expect(shown.draw(shown.previousEntry())).toContain("first question");

    await shown.runtime.dispose();
    await hidden.runtime.dispose();
  });

  it("draws the previous session's transcript above a rule at the seam", async () => {
    const session = await handOff("show");
    const drawn = session.draw(session.previousEntry());

    expect(drawn.indexOf("first question")).toBeGreaterThanOrEqual(0);
    expect(drawn.indexOf("first answer")).toBeGreaterThan(drawn.indexOf("first question"));
    expect(drawn.split("\n").at(-1)).toMatch(/^\s*── continued from previous session ─+$/);
    expect(drawn).not.toContain("second question");

    await session.runtime.dispose();
  });

  it("draws a not-found line when the previous session file is gone", async () => {
    const session = await startRuntime();
    const missing = "/nowhere/gone.jsonl";
    const entry = { type: "custom", customType: PREVIOUS, data: { file: missing, leafId: null } };
    const drawn = session.draw({ ...entry, id: "e", parentId: null, timestamp: "" } as pi.CustomEntry);

    expect(drawn.trim()).toMatch(/^── previous session not found ─+$/);
    expect(drawn).not.toContain(missing);

    await session.runtime.dispose();
  });
});
