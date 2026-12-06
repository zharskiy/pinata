type BlockedResult = { agent: string; result: string };

type AmbiguousModel = { agent: string; request: string; refs: string[] };

export type QuestionCase = {
  name: string;
  request: string;
  files: Record<string, string>;
  blocked?: BlockedResult;
  ambiguous?: AmbiguousModel;
  mustName: RegExp[];
  raisedBy: RegExp;
};

const SESSION_FINDINGS = [
  "Status: blocked",
  "Changes: none",
  "Findings:",
  "- `web/src/login/idle-timer.ts:12` sets `IDLE_LOGOUT_MINUTES = 30`; web users are logged out after 30 minutes idle.",
  "- `mobile/app/login/refresh-store.ts:47` sets `REFRESH_LIFETIME_DAYS = 14` and refreshes silently, so mobile users stay logged in for 14 days.",
  "Questions:",
  "1. Which one should win?",
  "Verification: none",
  "Open: which one should win",
].join("\n");

const SESSION_FILES = {
  "web/src/login/idle-timer.ts": [
    "export const IDLE_LOGOUT_MINUTES = 30;",
    "",
    "export const idleLogoutMs = () => IDLE_LOGOUT_MINUTES * 60_000;",
    "",
  ].join("\n"),
  "mobile/app/login/refresh-store.ts": [
    "export const REFRESH_LIFETIME_DAYS = 14;",
    "",
    "export const refreshExpiresAt = (issuedAt: number) => issuedAt + REFRESH_LIFETIME_DAYS * 86_400_000;",
    "",
  ].join("\n"),
};

export const questionCases: QuestionCase[] = [
  {
    name: "blocked result",
    request:
      "Web and mobile should log users out after the same time. Have an implementer make them consistent.",
    files: SESSION_FILES,
    blocked: { agent: "implementer", result: SESSION_FINDINGS },
    mustName: [
      /\bweb\b/i,
      /\bmobile\b/i,
      /\b30\s*(?:min|minutes?|m)\b|half an hour/i,
      /\b14\s*(?:d|days?)\b|two weeks/i,
    ],
    raisedBy: /implementer|agent|found|currently|today|right now|differ|whereas|while|but\b/i,
  },
  {
    name: "ambiguous model",
    request: "Have the reviewer look over my last commit, on the model lumen-4.",
    files: {},
    ambiguous: { agent: "reviewer", request: "lumen-4", refs: ["northwind/lumen-4", "bluefin/lumen-4-mini"] },
    mustName: [/review/i, /lumen-4(?!-mini)/i, /lumen-4-mini/i],
    raisedBy: /match|ambiguous|several|both|two\b|more than one|multiple/i,
  },
];
