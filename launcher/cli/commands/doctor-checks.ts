export type CheckStatus = "ok" | "warn" | "fail" | "skip";

export interface CheckResult {
  status: CheckStatus;
  detail: string;
  reasons?: string[];
  hint?: string;
  brief?: string;
  neutral?: boolean;
}

export type Section = "host" | "sandbox" | "network" | "credentials" | "leak sweep";

export type Group = "sessions" | "vm" | "sandbox" | "tls" | "secrets";

interface Placement {
  section: Section;
  group?: Group;
  quiet?: true;
}

const CHECKS = {
  pi: { section: "host" },
  "pi command": { section: "host", quiet: true },
  "provider hosts": { section: "host", quiet: true },
  sessions: { section: "host", group: "sessions" },
  "open files": { section: "host", quiet: true },
  "host side": { section: "host", quiet: true },
  "vm shares": { section: "sandbox", group: "vm" },
  vm: { section: "sandbox", group: "vm" },
  sandbox: { section: "sandbox" },
  "vm size": { section: "sandbox", group: "vm" },
  "file cache": { section: "sandbox", quiet: true },
  image: { section: "sandbox", group: "sandbox" },
  container: { section: "sandbox", group: "sandbox" },
  sync: { section: "sandbox", group: "sandbox" },
  "sessions share": { section: "sandbox", group: "sessions" },
  "sandbox checks": { section: "sandbox" },
  proxy: { section: "network", quiet: true },
  "proxy health": { section: "network", quiet: true },
  "parent proxy": { section: "network" },
  isolation: { section: "network" },
  tls: { section: "network" },
  "tls inspection": { section: "network", group: "tls" },
  "tls in sandbox": { section: "network", group: "tls" },
  mcp: { section: "network", quiet: true },
  blocked: { section: "network" },
  trust: { section: "credentials", group: "tls" },
  rule: { section: "credentials" },
  "mcp sign-in": { section: "credentials" },
  secrets: { section: "credentials" },
  "credential sweep": { section: "leak sweep", group: "secrets" },
  "mcp-auth sweep": { section: "leak sweep", group: "secrets" },
  "settings sweep": { section: "leak sweep", group: "secrets" },
} as const satisfies Record<string, Placement>;

export type CheckId = keyof typeof CHECKS;

export interface NamedCheck {
  id: CheckId;
  name?: string;
  result: CheckResult;
  note?: string;
  login?: boolean;
  configured?: boolean;
}

type Explained = Pick<CheckResult, "reasons" | "hint" | "brief">;

type SkipExplained = Explained & Pick<CheckResult, "neutral">;

export const VERBOSE_FLAG = "--verbose";

const ORDER = Object.keys(CHECKS) as CheckId[];

export const placementOf = (id: CheckId): Placement => CHECKS[id];

export const SECTIONS = [...new Set(ORDER.map((id) => placementOf(id).section))];

export const nameOf = (check: NamedCheck) => check.name ?? check.id;

const resultOf =
  (status: Exclude<CheckStatus, "skip">) =>
  (detail: string, more: Explained = {}): CheckResult => ({ status, detail, ...more });

export const passed = resultOf("ok");

export const warned = resultOf("warn");

export const failed = resultOf("fail");

export const skipped = (detail: string, more: SkipExplained = {}): CheckResult => ({
  status: "skip",
  detail,
  ...more,
});

export const isNeutral = (result: CheckResult) => result.status === "skip" && result.neutral === true;

export const inLayout = <T extends NamedCheck>(checks: T[]) =>
  [...checks].sort((left, right) => ORDER.indexOf(left.id) - ORDER.indexOf(right.id));

const tallyOf = (checks: NamedCheck[]) => {
  const tally: Record<CheckStatus, number> = { ok: 0, warn: 0, fail: 0, skip: 0 };

  checks.forEach((check) => {
    tally[check.result.status] += 1;
  });

  return tally;
};

export const verdictOf = (checks: NamedCheck[]) => {
  const tally = tallyOf(checks);

  return tally.fail > 0 ? "fail" : tally.warn > 0 ? "ok with warnings" : "ok";
};
