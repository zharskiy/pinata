import type { ChecklistSpec, Choice, NumberSpec } from "./types.ts";

export const DIGITS = /^[0-9]+$/;

export const numberProblem = (
  spec: Pick<NumberSpec, "initial" | "min" | "max" | "tooLow" | "tooHigh">,
  text: string,
) => {
  if (text === "") {
    return "Type a number.";
  }

  if (!DIGITS.test(text)) {
    return `Type a whole number, like ${spec.initial}.`;
  }

  const value = Number(text);

  if (value < spec.min) {
    return spec.tooLow;
  }

  return value > spec.max ? (spec.tooHigh ?? spec.tooLow) : undefined;
};

export const warningFor = (spec: Pick<NumberSpec, "warn">, value: number, warned: number | undefined) =>
  warned === value ? undefined : spec.warn?.(value);

export const initialIndex = <T>(choices: Choice<T>[], initial: T | undefined) =>
  Math.max(
    0,
    choices.findIndex((choice) => choice.value === initial),
  );

export const inOrder = <T>(choices: Choice<T>[], values: T[]) =>
  choices.map((choice) => choice.value).filter((value) => values.includes(value));

export const toggled = <T>(spec: Pick<ChecklistSpec<T>, "choices" | "alone">, ticked: T[], value: T) => {
  if (ticked.includes(value)) {
    return ticked.filter((each) => each !== value);
  }

  const kept = value === spec.alone ? [] : ticked.filter((each) => each !== spec.alone);

  return inOrder(spec.choices, [...kept, value]);
};
