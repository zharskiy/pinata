import { randomBytes } from "node:crypto";
import { readdirSync } from "node:fs";
import { basename } from "node:path";
import { errorMessage, settlesWithin } from "../../../../../shared/helpers/index.ts";
import {
  type AgentRuntime,
  type ChildSession,
  parseFrontmatter,
  type SkillInfo,
  type ToolSpec,
} from "../../../../platform/pi-adapter/index.ts";
import { readText } from "../../../../platform/shared/index.ts";
import { cutChars } from "../components/receipt.ts";
import { type AgentDefinition, grantOrNone } from "../model/agent-record.ts";
import { AGENT_SCOPE_ALL, ALL_SKILLS_TEXT } from "../model/agent-schema.ts";
import type { BusEvents } from "../model/events.ts";
import { NAMESPACE } from "../model/paths.ts";
import {
  checkProposal,
  type Known,
  type Proposal,
  type ProposalParams,
  proposalDefinition,
  RECORDED,
} from "./proposal.ts";
import { fillTemplate } from "./template.ts";

const SUGGEST_ID = `${NAMESPACE}-suggest`;

const ABORT_WAIT_MS = 5_000;

const INVALID_PROPOSAL_LIMIT = 3;

const INTERACTIVE_TERMS = [
  "AskUserQuestion",
  "questionnaire",
  "ask_user",
  "ask the user",
  "confirm with the user",
];

const DESCRIPTION_LIMIT = 200;

const LISTING_LIMIT = 60;

const SKIPPED_ENTRIES = [".git", "node_modules"];

type BriefInput = {
  template: string;
  cwd: string;
  listing: string;
  leads: AgentDefinition[];
  candidates: SkillInfo[];
};

const skillBody = (text: string) => {
  const parsed = parseFrontmatter(text);

  return "body" in parsed ? parsed.body : text;
};

const isInteractive = (text: string) => {
  const lower = skillBody(text).toLowerCase();

  return INTERACTIVE_TERMS.some((term) => lower.includes(term.toLowerCase()));
};

export const candidateSkills = (catalog: SkillInfo[]) => {
  const classified = catalog.map((skill) => {
    const text = readText(skill.path);

    return { skill, interactive: text !== undefined && isInteractive(text) };
  });

  return {
    candidates: classified.filter((entry) => !entry.interactive).map((entry) => entry.skill),
    interactive: classified.filter((entry) => entry.interactive).map((entry) => entry.skill.name),
  };
};

export const projectListing = (cwd: string, limit = LISTING_LIMIT) => {
  try {
    const entries = readdirSync(cwd, { withFileTypes: true })
      .filter((entry) => !SKIPPED_ENTRIES.includes(entry.name))
      .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name))
      .sort();
    const shown = entries.slice(0, limit).join(", ") || "(empty)";

    return entries.length > limit ? `${shown} and ${entries.length - limit} more` : shown;
  } catch (error) {
    return `(cannot list: ${errorMessage(error)})`;
  }
};

const skillsText = (lead: AgentDefinition) =>
  lead.skills === AGENT_SCOPE_ALL ? `${AGENT_SCOPE_ALL} (${ALL_SKILLS_TEXT})` : grantOrNone(lead.skills);

const leadLine = (lead: AgentDefinition) =>
  `- ${lead.name}: ${lead.description} | tools: ${grantOrNone(lead.tools)} | skills: ${skillsText(lead)}`;

const skillLine = (skill: SkillInfo) => {
  const name = skill.scope === "project" ? `${skill.name} [project]` : skill.name;

  return skill.description
    ? `- ${name}: ${cutChars(skill.description, DESCRIPTION_LIMIT)}`
    : `- ${name} (no description)`;
};

export const autosetupBrief = ({ template, cwd, listing, leads, candidates }: BriefInput) => {
  const values: Record<string, string> = {
    project: `${basename(cwd)} (${cwd})`,
    listing,
    leads: leads.map(leadLine).join("\n"),
    skills: candidates.map(skillLine).join("\n"),
  };

  return fillTemplate(template, values);
};

type SuggestionInput = {
  runtime: AgentRuntime;
  cwd: string;
  brief: string;
  known: Known;
  reserveTokens: number;
  report: (payload: BusEvents["agent:usage"]) => void;
};

export type SuggestionOutcome = { stopped: true } | { proposal: Proposal } | { error: string };

export type Suggestion = { done: Promise<SuggestionOutcome>; stop(): Promise<void> };

const settledOutcome = (
  aborted: boolean,
  proposal: Proposal | undefined,
  failure: string | undefined,
): SuggestionOutcome => {
  if (proposal) {
    return { proposal };
  }

  if (aborted) {
    return { stopped: true };
  }

  const reason = failure ? `: ${failure}` : "";

  return { error: `the suggestion agent gave no proposal${reason}` };
};

const watchChild = (child: ChildSession, recorded: () => Proposal | undefined, report: () => void) => {
  let settled = false;

  const done = new Promise<SuggestionOutcome>((resolve) => {
    let failure: string | undefined;

    child.subscribe((event) => {
      if (event.type === "assistant_message" && event.stopReason === "error") {
        failure = event.errorMessage;
      }

      if (event.type === "settled") {
        settled = true;
        report();
        child.dispose().catch(() => undefined);
        resolve(settledOutcome(event.aborted, recorded(), failure));
      }
    });
  });

  const stop = async () => {
    if (settled) {
      return;
    }

    await settlesWithin(child.abort(), ABORT_WAIT_MS);

    if (!settled) {
      report();
      await child.dispose().catch(() => undefined);
    }
  };

  return { done, stop };
};

export const startSuggestion = async ({
  runtime,
  cwd,
  brief,
  known,
  reserveTokens,
  report,
}: SuggestionInput): Promise<Suggestion | { error: string }> => {
  let proposal: Proposal | undefined;
  let invalid = 0;

  const tool: ToolSpec<ProposalParams> = {
    ...proposalDefinition,
    execute: async (params) => {
      const checked = checkProposal(params, known);

      if ("error" in checked) {
        invalid += 1;

        return { text: checked.error, isError: true, terminate: invalid >= INVALID_PROPOSAL_LIMIT };
      }

      proposal = checked;

      return { text: RECORDED, terminate: true };
    },
  };
  try {
    const main = runtime.resolveModel(undefined);
    const child = await runtime.spawn({
      id: SUGGEST_ID,
      cwd,
      model: main.kind === "resolved" ? main.model.ref : "",
      thinking: runtime.defaultThinking(),
      tools: [],
      mcp: false,
      skills: [],
      promptAppend: [],
      reserveTokens,
      customTools: [tool],
    });
    const id = `${SUGGEST_ID}-${randomBytes(6).toString("hex")}`;
    const suggestion = watchChild(
      child,
      () => proposal,
      () => report({ id, usage: child.ownUsage(), model: child.modelRef() }),
    );

    child.start(brief);

    return suggestion;
  } catch (error) {
    return { error: `cannot start the suggestion: ${errorMessage(error)}` };
  }
};
