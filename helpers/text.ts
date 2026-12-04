const segmenter = new Intl.Segmenter();

export const splitGraphemes = (text: string) => Array.from(segmenter.segment(text), ({ segment }) => segment);
