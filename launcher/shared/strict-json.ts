const STRING_OR_COMMENT = /"(?:\\.|[^"\\])*"|\/\/[^\n]*/g;

const STRING_OR_TRAILING_COMMA = /"(?:\\.|[^"\\])*"|,(?=\s*[}\]])/g;

const keepStrings = (match: string) => (match.startsWith('"') ? match : "");

export const strictJson = (text: string) =>
  text
    .replace(/^\uFEFF/, "")
    .replace(STRING_OR_COMMENT, keepStrings)
    .replace(STRING_OR_TRAILING_COMMA, keepStrings);
