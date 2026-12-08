import type { KeyPress } from "../../../../platform/pi-adapter/index.ts";
import { clampIndex } from "../../../../platform/ui-kit/index.ts";

type CursorKey = "up" | "down" | "pageUp" | "pageDown" | "home" | "end";

const STEPS: Record<CursorKey, (cursor: number, count: number, page: number) => number> = {
  up: (cursor) => cursor - 1,
  down: (cursor) => cursor + 1,
  pageUp: (cursor, _, page) => cursor - page,
  pageDown: (cursor, _, page) => cursor + page,
  home: () => 0,
  end: (_, count) => count - 1,
};

export const isCursorKey = (name: KeyPress["name"]): name is CursorKey => Object.hasOwn(STEPS, name);

export const stepCursor = (name: CursorKey, cursor: number, count: number, page = count) =>
  clampIndex(STEPS[name](cursor, count, page), count);
