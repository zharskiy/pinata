const GROUPED = new Intl.NumberFormat("en-US");

export const noun = (count: number, word: string, plural = `${word}s`) => (count === 1 ? word : plural);

export const groupedNumber = (count: number) => GROUPED.format(count);

export const counted = (count: number, word: string, plural?: string) =>
  `${groupedNumber(count)} ${noun(count, word, plural)}`;
