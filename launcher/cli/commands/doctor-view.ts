import { noun } from "../../../shared/helpers/index.ts";
import {
  type CheckId,
  type CheckResult,
  type Group,
  inLayout,
  isNeutral,
  type NamedCheck,
  passed,
  placementOf,
  type Section,
  VERBOSE_FLAG,
} from "./doctor-checks.ts";

export interface Row extends NamedCheck {
  section: Section;
}

type GroupDetail = (
  brief: (id: CheckId) => string | undefined,
  has: (id: CheckId) => boolean,
) => string | undefined;

const joined = (separator: string, parts: Array<string | undefined>) =>
  parts.filter((part) => part !== undefined && part !== "").join(separator);

const GROUPS: Record<Group, GroupDetail> = {
  sessions: (brief) => joined(", ", [brief("sessions"), brief("sessions share")]),
  vm: (brief, has) => joined(", ", [has("vm") ? "running" : undefined, brief("vm size"), brief("vm shares")]),
  sandbox: (brief, has) => (has("container") ? `starts here (${brief("image") || "its image"})` : undefined),
  tls: (brief, has) =>
    joined("; ", [
      brief("tls inspection"),
      has("tls in sandbox") ? "the sandbox trusts HTTPS through the proxy" : undefined,
    ]),
  secrets: (brief) => joined("; ", ["no real credential inside the sandbox", brief("credential sweep")]),
};

const isQuiet = (result: CheckResult) => result.status === "ok" || isNeutral(result);

const hasReasons = (result: CheckResult) => (result.reasons ?? []).length > 0;

const isRule = (check: NamedCheck) => check.id === "rule";

const isPassingRule = (check: NamedCheck) => isRule(check) && check.result.status === "ok";

const rulesSummary = (passing: Row[], others: boolean): Row => {
  const logins = passing.every((check) => check.login === true);
  const rule = logins ? "login" : "credential rule";

  return {
    id: "rule",
    name: logins ? "logins" : "credential hosts",
    section: "credentials",
    result: passed(
      `${passing.length} ${others ? "other " : ""}${noun(passing.length, rule)} answered through the proxy (${VERBOSE_FLAG} lists them)`,
    ),
  };
};

const collapsed = (checks: Row[]) => {
  const passing = checks.filter(isPassingRule);

  if (passing.length === 0) {
    return checks;
  }

  const last = checks.findLastIndex(isRule);
  const others = checks.some((check) => isRule(check) && !isPassingRule(check));

  return checks.flatMap((check, index) => [
    ...(isPassingRule(check) ? [] : [check]),
    ...(index === last ? [rulesSummary(passing, others)] : []),
  ]);
};

const mergedRow = (group: Group, members: NamedCheck[]): NamedCheck[] | undefined => {
  if (members.length === 0 || !members.every((member) => isQuiet(member.result))) {
    return undefined;
  }

  const ok = members.filter((member) => member.result.status === "ok");
  const brief = (id: CheckId) => ok.find((member) => member.id === id)?.result.brief;
  const has = (id: CheckId) => ok.some((member) => member.id === id);
  const detail = GROUPS[group](brief, has);

  if (detail === undefined || detail === "") {
    return undefined;
  }

  const reasons = members.flatMap((member) => member.result.reasons ?? []);

  return [{ id: group, result: passed(detail, reasons.length === 0 ? {} : { reasons }) }];
};

const grouped = (checks: NamedCheck[]) =>
  (Object.keys(GROUPS) as Group[]).reduce((rows, group) => {
    const isMember = (check: NamedCheck) => placementOf(check.id).group === group;
    const merged = mergedRow(group, rows.filter(isMember));

    return merged === undefined
      ? rows.filter((check) => !isMember(check) || !isQuiet(check.result) || hasReasons(check.result))
      : [...rows.filter((check) => !isMember(check)), ...merged];
  }, checks);

const isHiddenWhenOk = (check: NamedCheck) => placementOf(check.id).quiet === true;

const isShown = (check: NamedCheck) => {
  if (isNeutral(check.result)) {
    return hasReasons(check.result);
  }

  if (check.result.status !== "ok" || !isHiddenWhenOk(check)) {
    return true;
  }

  return check.result.brief !== undefined || hasReasons(check.result);
};

const shownByDefault = (check: NamedCheck): Row => {
  const { section } = placementOf(check.id);
  const moved: Row = { ...check, section: section === "leak sweep" ? "credentials" : section };
  const { brief } = check.result;

  return check.id === "mcp" && check.result.status === "ok" && brief !== undefined
    ? { ...moved, result: { ...moved.result, detail: brief } }
    : moved;
};

const withNote = (check: Row): Row =>
  check.note === undefined
    ? check
    : {
        ...check,
        result: { ...check.result, detail: joined(" ", [check.result.detail, `(${check.note})`]) },
      };

export const verboseRows = (checks: NamedCheck[]) =>
  inLayout(checks).map((check) => withNote({ ...check, section: placementOf(check.id).section }));

const withFailedRuleNote = (check: Row) =>
  isRule(check) && check.configured === true && check.result.status !== "ok" ? withNote(check) : check;

export const defaultRows = (checks: NamedCheck[]) =>
  collapsed(inLayout(grouped(checks).filter(isShown).map(shownByDefault))).map(withFailedRuleNote);
