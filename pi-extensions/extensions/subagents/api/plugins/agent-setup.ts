import { errorMessage } from "../../../../../shared/helpers/index.ts";
import type { SessionInfo } from "../../../../platform/pi-adapter/index.ts";
import { AWAITING_INPUT_CHANNEL, type SettingsScope } from "../../../../platform/shared/index.ts";
import {
  autosetupBrief,
  candidateSkills,
  projectListing,
  proposalTool,
} from "../../core/agent-setup/autosetup.ts";
import { type Proposal, proposalUnchanged } from "../../core/agent-setup/proposal.ts";
import type { SetupChange } from "../../core/agent-setup/scope.ts";
import {
  overriddenFields,
  type ResetField,
  resetFields,
  writeChanges,
} from "../../core/agent-setup/write.ts";
import {
  type AgentDefinition,
  type AgentRecord,
  chainTerminal,
  isLead,
  SETUP_CALLER,
  type SetupWord,
} from "../../core/model/agent-record.ts";
import { INHERIT_MODEL } from "../../core/model/agent-schema.ts";
import { NAMESPACE, readPrompt } from "../../core/model/paths.ts";
import type { Plugin } from "../../core/model/plugin.ts";
import { DEFAULTS_FILE, settingsPaths } from "../../core/model/settings.ts";
import type { SetupContext } from "../../ui/agent-setup/form.ts";
import { setupForm } from "../../ui/agent-setup/setup-overlay.ts";

const setupOrder = (left: AgentDefinition, right: AgentDefinition) =>
  Number(!isLead(left)) - Number(!isLead(right)) ||
  Number(left.source !== "builtin") - Number(right.source !== "builtin") ||
  left.name.localeCompare(right.name);

type ResetWord = "reset-models" | "reset-skills";

const RESETS: Record<ResetWord, { fields: ResetField[]; title: string; removes: string; after: string }> = {
  "reset-models": {
    fields: ["model", "thinking"],
    title: "Reset agent models?",
    removes: "model and thinking",
    after: `the models and thinking of their agent files and of ${DEFAULTS_FILE}`,
  },
  "reset-skills": {
    fields: ["skills"],
    title: "Reset agent skills?",
    removes: "skills",
    after: "the skills of their agent files",
  },
};

const SUGGEST_AGENT = "general";

const SUGGEST_STARTED = `started the ${SUGGEST_AGENT} agent to suggest skills for the lead agents; it shows in the agents panel and the setup form opens when its proposal is ready`;

const SUGGEST_LABEL = "suggest skills for the lead agents";

type PendingSuggestion = { batchId: string; recordId: string; found: { proposal?: Proposal } };

const changeSummary = (changes: SetupChange[]) =>
  changes.map((change) => `${change.name} (${Object.keys(change.patch).join(", ")})`).join(", ");

export const agentSetupPlugin: Plugin = {
  id: "agent-setup",
  requires: ["agent-definitions"],
  enable: ({ host, runtime, bus, services, paths }) => {
    const definitions = services.require("definitions");
    const autosetupPrompt = readPrompt(paths.root, "autosetup-skills.md");

    let suggestion: PendingSuggestion | undefined;
    let stopped = false;

    const notify = (message: string, level: "info" | "warning" | "error") =>
      host.ui.notify(`${NAMESPACE}: ${message}`, level);

    const takesArgs = (word: SetupWord, args: string) => {
      if (args.trim()) {
        notify(`/agents ${word} takes no arguments; run it alone`, "error");
      }

      return Boolean(args.trim());
    };

    const outsideTerminal = (word: SetupWord) => {
      const info = host.session();

      if (info.mode === "tui") {
        return false;
      }

      const files = settingsPaths(info);

      notify(
        `/agents ${word} needs the interactive terminal; edit "agents" in ${files.project} or ${files.user}`,
        "error",
      );

      return true;
    };

    const save = (scope: SettingsScope, changes: SetupChange[]) => {
      const info = host.session();
      const paths = settingsPaths(info);

      if (scope === "project" && !info.projectTrusted) {
        notify(`not saved: this project is not trusted, so ${paths.project} is not read`, "error");
        return;
      }

      const failure = writeChanges(info, scope, changes);

      if (failure) {
        notify(failure, "error");
        return;
      }

      definitions.reload();
      notify(`saved ${changeSummary(changes)} to ${paths[scope]}; agents started from now on use it`, "info");

      const shadowed =
        scope === "user" && info.projectTrusted ? overriddenFields(paths.project, changes) : [];

      if (shadowed.length > 0) {
        notify(`${paths.project} also sets ${shadowed.join(", ")} and wins`, "warning");
      }
    };

    const apply = (result: { scope: SettingsScope; changes: SetupChange[] } | undefined) => {
      if (!result) {
        return;
      }

      if (result.changes.length === 0) {
        notify("nothing changed", "info");
        return;
      }

      save(result.scope, result.changes);
    };

    const context = (info: SessionInfo, proposal?: Proposal): SetupContext => ({
      agents: definitions
        .list()
        .sort(setupOrder)
        .map((definition) => {
          const initial = {
            model: definition.model ?? INHERIT_MODEL,
            thinking: definition.thinking,
            skills: definition.skills,
          };
          const proposed = proposal?.lists[definition.name];
          const agent = {
            name: definition.name,
            role: isLead(definition) ? ("lead" as const) : ("chore" as const),
            description: definition.description,
            tools: definition.tools,
            mcp: definition.mcp !== false,
            initial,
          };

          return proposed
            ? { ...agent, proposed: { ...initial, skills: proposed }, note: proposal?.notes[definition.name] }
            : agent;
        }),
      models: runtime.availableModels(),
      skills: runtime.skillCatalog(),
      trusted: info.projectTrusted,
      project: proposal?.project,
    });

    const runSetup = async (args: string) => {
      if (takesArgs("setup", args) || outsideTerminal("setup")) {
        return;
      }

      const info = host.session();

      apply(await host.ui.showForm(setupForm(context(info), settingsPaths(info))));
    };

    const awaitingInput = (waiting: boolean) =>
      host.publish(AWAITING_INPUT_CHANNEL, { source: NAMESPACE, waiting, title: "agent skills" });

    const reviewProposal = async (proposal: Proposal) => {
      const info = host.session();

      awaitingInput(true);

      try {
        return await host.ui.showForm(setupForm(context(info, proposal), settingsPaths(info)));
      } finally {
        awaitingInput(false);
      }
    };

    const finishSuggestion = async (record: AgentRecord, proposal: Proposal | undefined) => {
      if (record.state !== "done" || !proposal) {
        const how =
          record.state === "done"
            ? "ended without a proposal"
            : `${record.state}${record.error ? ` (${record.error})` : ""}`;

        notify(`the skills suggestion ${how}; nothing to review`, "warning");
        return;
      }

      if (proposalUnchanged(proposal, (lead) => definitions.get(lead)?.skills)) {
        notify("nothing to change: the proposal matches the current lists", "info");
        return;
      }

      apply(await reviewProposal(proposal));
    };

    const settleSuggestion = (batchId: string) => {
      const pending = suggestion;
      const registry = services.require("registry");
      const first = pending && registry.get(pending.recordId);

      if (stopped || !pending || pending.batchId !== batchId || !first) {
        return;
      }

      suggestion = undefined;

      finishSuggestion(chainTerminal(registry, first), pending.found.proposal).catch((error: unknown) =>
        notify(`skills suggestion failed: ${errorMessage(error)}`, "error"),
      );
    };

    const offSettled = bus.on("batch:settled", ({ batchId }) => settleSuggestion(batchId));

    const suggest = async (args: string) => {
      if (takesArgs("suggest", args) || outsideTerminal("suggest")) {
        return;
      }

      if (!services.has("runner")) {
        notify("/agents suggest needs the run-agent plugin, which is disabled", "error");
        return;
      }

      if (suggestion) {
        notify("a skills suggestion is already running", "info");
        return;
      }

      const leadAgents = definitions.list().filter(isLead);
      const { candidates, interactive } = candidateSkills(runtime.skillCatalog());

      if (leadAgents.length === 0 || candidates.length === 0) {
        notify(leadAgents.length === 0 ? "no lead agents to set up" : "no skills to propose", "info");
        return;
      }

      const { cwd } = host.session();
      const found: PendingSuggestion["found"] = {};
      const tool = proposalTool(
        {
          agents: definitions.list().map((definition) => definition.name),
          leads: leadAgents.map((definition) => definition.name),
          skills: candidates.map((skill) => skill.name),
          interactive,
        },
        (proposal) => {
          found.proposal = proposal;
        },
      );
      const task = autosetupBrief({
        template: autosetupPrompt,
        cwd,
        listing: projectListing(cwd),
        leads: leadAgents,
        candidates,
      });

      const item = { agent: SUGGEST_AGENT, task, description: SUGGEST_LABEL, tools: [tool] };

      try {
        const started = services.require("runner").startBatch([item], { callerId: SETUP_CALLER });

        suggestion = { batchId: started.batchId, recordId: started.records[0].id, found };
      } catch (error) {
        notify(`cannot start the skills suggestion: ${errorMessage(error)}`, "error");
        return;
      }

      notify(SUGGEST_STARTED, "info");
    };

    const reset = (word: ResetWord) => async (args: string) => {
      if (takesArgs(word, args)) {
        return;
      }

      const { fields, title, removes, after } = RESETS[word];
      const info = host.session();
      const files = settingsPaths(info);
      const scopes: SettingsScope[] = info.projectTrusted ? ["user", "project"] : ["user"];
      const planned = resetFields(info, scopes, fields, false);

      if (planned.error) {
        notify(planned.error, "error");
        return;
      }

      if (planned.paths.length === 0) {
        notify(
          `nothing to reset: no ${removes} in ${scopes.map((scope) => files[scope]).join(" or ")}`,
          "info",
        );
        return;
      }

      const message =
        `Removes ${removes} from every agent in:\n${planned.paths.join("\n")}\n` +
        `Other settings and the agent files (agents/*.md) are not changed; agents started from now on use ${after}.`;

      if (!(await host.ui.confirm(title, message))) {
        notify("nothing reset", "info");
        return;
      }

      const written = resetFields(info, scopes, fields, true);

      definitions.reload();

      if (written.error) {
        const already = written.paths.length > 0 ? `; already reset in ${written.paths.join(" and ")}` : "";

        notify(`${written.error}${already}`, "error");
        return;
      }

      notify(
        `reset ${removes} in ${written.paths.join(" and ")}; agents started from now on use the defaults`,
        "info",
      );
    };

    services.provide("agentSetup", {
      run: {
        setup: runSetup,
        suggest,
        "reset-models": reset("reset-models"),
        "reset-skills": reset("reset-skills"),
      },
    });

    return () => {
      stopped = true;
      offSettled();
    };
  },
};
