import { readdirSync } from "node:fs";
import { basename } from "node:path";
import { errorMessage } from "../../../../../shared/helpers/index.ts";
import { parseFrontmatter, type SkillInfo, type ToolSpec } from "../../../../platform/pi-adapter/index.ts";
import { readText } from "../../../../platform/shared/index.ts";
import { cutChars } from "../components/receipt.ts";
import { type AgentDefinition, grantOrNone } from "../model/agent-record.ts";
import { AGENT_SCOPE_ALL, ALL_SKILLS_TEXT } from "../model/agent-schema.ts";
import {
  checkProposal,
  type Known,
  type Proposal,
  type ProposalParams,
  proposalDefinition,
  RECORDED,
} from "./proposal.ts";
import { fillTemplate } from "./template.ts";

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

export const proposalTool = (
  known: Known,
  record: (proposal: Proposal) => void,
): ToolSpec<ProposalParams> => ({
  ...proposalDefinition,
  execute: async (params) => {
    const checked = checkProposal(params, known);

    if ("error" in checked) {
      return { text: checked.error, isError: true };
    }

    record(checked);

    return { text: RECORDED };
  },
});
