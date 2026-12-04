export const noun = (count: number, word: string, plural = `${word}s`) => (count === 1 ? word : plural);

export const counted = (count: number, word: string, plural?: string) =>
  `${count} ${noun(count, word, plural)}`;
