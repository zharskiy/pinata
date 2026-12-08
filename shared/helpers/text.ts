const segmenter = new Intl.Segmenter();

export const replaceLiteral = (text: string, search: string, replacement: string) =>
  text.replaceAll(search, () => replacement);

export const splitGraphemes = (text: string) => Array.from(segmenter.segment(text), ({ segment }) => segment);
