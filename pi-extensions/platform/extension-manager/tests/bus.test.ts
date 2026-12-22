import { describe, expect, it } from "vitest";
import { createBus } from "../bus.ts";

type Events = { changed: { id: string }; closed: number };

describe("bus", () => {
  it("isolates listener errors and supports unsubscribe", () => {
    const errors: unknown[] = [];
    const bus = createBus<Events>((error) => errors.push(error));
    const seen: string[] = [];

    bus.on("changed", () => {
      throw new Error("boom");
    });

    const off = bus.on("changed", ({ id }) => seen.push(id));

    bus.emit("changed", { id: "a" });
    off();
    bus.emit("changed", { id: "b" });

    expect(seen).toEqual(["a"]);
    expect(errors).toHaveLength(2);
  });
});
