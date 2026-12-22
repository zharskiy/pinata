import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { describe, expect, it } from "vitest";
import { createWorkingUi } from "../ui/working-message.ts";

const fakeCtx = () => {
  const messages: (string | undefined)[] = [];

  const ctx = {
    ui: {
      setWorkingMessage: (message?: string) => {
        messages.push(message);
      },
    },
  } as unknown as ExtensionContext;

  return { ctx, messages };
};

describe("createWorkingUi", () => {
  it("sets and restores the message", () => {
    const { ctx, messages } = fakeCtx();
    const ui = createWorkingUi(() => ctx);

    ui.setWorkingMessage("Running");
    ui.setWorkingMessage(undefined);

    expect(messages).toEqual(["Running", undefined]);
  });

  it("does nothing outside tui mode", () => {
    const ui = createWorkingUi(() => undefined);

    expect(() => {
      ui.setWorkingMessage("Running");
      ui.setWorkingVisible(false);
    }).not.toThrow();
  });
});
