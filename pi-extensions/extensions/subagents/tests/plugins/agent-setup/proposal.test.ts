import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkProposal, PROPOSAL_TOOL, type ProposalParams } from "../../../core/agent-setup/proposal.ts";
import { PACKAGE_ROOT } from "../../support/subagents-harness.ts";

const KNOWN = {
  agents: ["fetch", "planner", "reviewer", "scout"],
  leads: ["planner", "reviewer"],
  skills: ["docs", "search", "lint", "tests", "git", "ci"],
  interactive: ["asker"],
};

const proposal = (assignments: ProposalParams["assignments"], reasons: ProposalParams["reasons"] = []) =>
  checkProposal({ project: "A web app", assignments, reasons }, KNOWN);

describe("autosetup brief template", () => {
  it("ships a brief that names the proposal tool and uses only the placeholders autosetup fills", () => {
    const template = readFileSync(join(PACKAGE_ROOT, "prompts", "autosetup-skills.md"), "utf8");

    expect(template).toContain(PROPOSAL_TOOL);
    expect(template.match(/\{\{(\w+)\}\}/g)).toEqual([
      "{{project}}",
      "{{listing}}",
      "{{leads}}",
      "{{skills}}",
    ]);
  });
});

describe("checkProposal", () => {
  it("keeps the order, drops repeated skills and joins the reasons into a note", () => {
    const result = proposal(
      [{ lead: "reviewer", skills: ["search", "docs", "search"] }],
      [
        { skill: "docs", why: "writes the docs" },
        { skill: "search", why: "finds prior art" },
        { skill: "lint", why: "not proposed" },
      ],
    );

    expect(result).toEqual({
      project: "A web app",
      lists: { reviewer: ["search", "docs"] },
      notes: { reviewer: "search: finds prior art; docs: writes the docs" },
    });
  });

  it("refuses non-leads without saying why", () => {
    const result = proposal([
      { lead: "fetch", skills: [] },
      { lead: "scout", skills: [] },
    ]);

    expect(result).toHaveProperty("error");
    expect("error" in result && result.error).toContain("fetch is not set up here; scout is not set up here");
  });

  it("lists every problem at once with the names it accepts", () => {
    const result = checkProposal(
      {
        project: " ",
        assignments: [
          { lead: "nobody", skills: [] },
          { lead: "planner", skills: ["ghost"] },
          { lead: "reviewer", skills: ["docs", "search", "lint", "tests", "git", "ci"] },
          { lead: "reviewer", skills: [] },
        ],
        reasons: [],
      },
      KNOWN,
    );

    expect(result).toEqual({
      error:
        "Error: project: say in one line what kind of project this is; reviewer is listed more than once; " +
        'no agent named "nobody"; no skill named "ghost" here; reviewer: at most 5 skills. ' +
        "Lead agents: planner, reviewer. Skills: docs, search, lint, tests, git, ci. Fix the call and call again.",
    });
  });

  it("refuses a skill left out as interactive with its own reason", () => {
    const result = proposal([{ lead: "planner", skills: ["asker", "ghost"] }]);

    expect("error" in result && result.error).toContain(
      '"asker" asks the user; agents cannot use it; no skill named "ghost" here',
    );
  });
});
