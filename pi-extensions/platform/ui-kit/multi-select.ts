import { groupedNumber } from "../../../shared/helpers/index.ts";
import { type KeyPress, PAD, type ThemeLike } from "../pi-adapter/index.ts";
import { padRows } from "../shared/index.ts";
import { MARKS, pointerMark } from "./glyphs.ts";
import { cursorKey } from "./list.ts";

type MultiOption = { label: string; description?: string };

export type MultiState = { cursor: number; checked: readonly boolean[] };

const scrollWindow = (count: number, cursor: number, height: number) => {
  const size = Math.max(1, height);
  const start = Math.max(0, Math.min(cursor - Math.floor(size / 2), count - size));

  return { start, end: Math.min(count, start + size) };
};

const NONE_AVAILABLE = "(none available)";

export const moreRow = (theme: ThemeLike, arrow: "↑" | "↓", hidden: number, width: number) =>
  hidden > 0
    ? `${PAD}${theme.fg("dim", theme.truncate(`${arrow} ${groupedNumber(hidden)} more`, Math.max(1, width - theme.width(PAD))))}`
    : "";

const emptyRow = (theme: ThemeLike, text: string, width: number) =>
  `${PAD}${theme.fg("muted", theme.truncate(text, Math.max(1, width - PAD.length)))}`;

export const scrolledLines = (
  theme: ThemeLike,
  count: number,
  cursor: number,
  height: number,
  width: number,
  row: (index: number, chosen: boolean) => string[],
  empty = NONE_AVAILABLE,
) => {
  const { start, end } = scrollWindow(count, cursor, height);
  const rows = Array.from({ length: end - start }, (_, offset) => start + offset).flatMap((index) =>
    row(index, index === cursor),
  );

  const shown = count === 0 ? [emptyRow(theme, empty, width)] : rows;

  return [
    moreRow(theme, "↑", start, width),
    ...padRows(shown, Math.max(1, height)),
    moreRow(theme, "↓", count - end, width),
  ];
};

const fill = (state: MultiState, value: boolean): MultiState => ({
  ...state,
  checked: state.checked.map(() => value),
});

const toggle = (state: MultiState): MultiState => ({
  ...state,
  checked: state.checked.map((value, index) => (index === state.cursor ? !value : value)),
});

export const multiKey = (key: KeyPress, state: MultiState): MultiState | undefined => {
  const count = state.checked.length;
  const cursor = cursorKey(key, state.cursor, count);

  if (cursor !== undefined) {
    return count === 0 ? state : { ...state, cursor };
  }

  if (key.name === "space") {
    return count === 0 ? state : toggle(state);
  }

  if (key.name === "other" && (key.shortcut === "a" || key.shortcut === "n")) {
    return fill(state, key.shortcut === "a");
  }

  return undefined;
};

const ROW_MARKS = `${MARKS.pointer} [ ] `;

const descriptionRoom = (theme: ThemeLike, label: string, width: number) =>
  width - theme.width(`${PAD}${ROW_MARKS}`) - theme.width(label) - 2;

export const multiLines = (
  theme: ThemeLike,
  options: readonly MultiOption[],
  state: MultiState,
  width: number,
  height: number,
  empty?: string,
) => {
  const row = (index: number, chosen: boolean) => {
    const option = options[index];
    const box = state.checked[index] ? theme.fg("success", "[x]") : theme.fg("muted", "[ ]");
    const first = `${PAD}${pointerMark(theme, chosen)} ${box} `;
    const name = option?.label ?? "";
    const label = theme.fg(chosen ? "accent" : "text", name);
    const room = descriptionRoom(theme, name, width);
    const description =
      option?.description && room > 0
        ? `  ${theme.fg("muted", theme.truncate(option.description, room))}`
        : "";

    return [`${first}${theme.truncate(`${label}${description}`, Math.max(1, width - theme.width(first)))}`];
  };

  return scrolledLines(theme, options.length, state.cursor, height, width, row, empty);
};
