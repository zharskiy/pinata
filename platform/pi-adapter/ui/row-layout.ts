import { stripVTControlCharacters } from "node:util";
import type { ThemeLike } from "../types/theme.ts";

export const PAD = " ";

export const CHILD_COLUMN = 4;

export const CHILD_MARK = "↳";

export const isBlankLine = (line: string) => stripVTControlCharacters(line).trim() === "";

export const sameLines = (a: readonly string[], b: readonly string[]) =>
  a === b || (a.length === b.length && a.every((line, index) => line === b[index]));

export const childLead = (theme: ThemeLike) => `  ${theme.fg("dim", CHILD_MARK)} `;
