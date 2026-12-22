import { errorMessage } from "../../../../../shared/helpers/index.ts";
import type { SessionInfo } from "../../../../platform/pi-adapter/index.ts";
import { AWAITING_INPUT_CHANNEL, type SettingsScope } from "../../../../platform/shared/index.ts";
import {
  autosetupBrief,
  candidateSkills,
  projectListing,
  type Suggestion,
  type SuggestionOutcome,
  startSuggestion,
} from "../../core/agent-setup/autosetup.ts";
import { CREATE_USAGE, createAgentCommand } from "../../core/agent-setup/create.ts";
import { type Proposal, proposalUnchanged } from "../../core/agent-setup/proposal.ts";
import type { SetupChange } from "../../core/agent-setup/scope.ts";
import {
  overriddenFields,
  type ResetField,
  resetFields,
  writeChanges,
} from "../../core/agent-setup/write.ts";
import { type AgentDefinition, isLead, type SetupWord } from "../../core/model/agent-record.ts";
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

const SUGGEST_STARTED =
  "suggesting skills for the lead agents in the background; the setup form opens when the proposal is ready";

const changeSummary = (changes: SetupChange[]) =>
  changes.map((change) => `${change.name} (${Object.keys(change.patch).join(", ")})`).join(", ");

export const agentSetupPlugin = (readOnlyUserScope: boolean): Plugin => ({
  id: "agent-setup",
  requires: ["agent-definitions"],
  enable: ({ host, runtime, bus, services, settings, paths }) => {
    const definitions = services.require("definitions");
    const createPrompt = readPrompt(paths.root, "create-agent.md");
    const autosetupPrompt = readPrompt(paths.root, "autosetup-skills.md");

    let suggestion: Promise<Suggestion | { error: string }> | undefined;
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

    const leads = () => definitions.list().filter(isLead);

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

    const finishSuggestion = async (outcome: SuggestionOutcome) => {
      if (stopped || "stopped" in outcome) {
        return;
      }

      if ("error" in outcome) {
        notify(outcome.error, "error");
        return;
      }

      if (proposalUnchanged(outcome.proposal, (lead) => definitions.get(lead)?.skills)) {
        notify("nothing to change: the proposal matches the current lists", "info");
        return;
      }

      apply(await reviewProposal(outcome.proposal));
    };

    const suggest = async (args: string) => {
      if (takesArgs("suggest", args) || outsideTerminal("suggest")) {
        return;
      }

      if (suggestion) {
        notify("a skills suggestion is already running", "info");
        return;
      }

      const leadAgents = leads();
      const { candidates, interactive } = candidateSkills(runtime.skillCatalog());

      if (leadAgents.length === 0 || candidates.length === 0) {
        notify(leadAgents.length === 0 ? "no lead agents to set up" : "no skills to propose", "info");
        return;
      }

      const { cwd } = host.session();

      suggestion = startSuggestion({
        runtime,
        cwd,
        brief: autosetupBrief({
          template: autosetupPrompt,
          cwd,
          listing: projectListing(cwd),
          leads: leadAgents,
          candidates,
        }),
        known: {
          agents: definitions.list().map((definition) => definition.name),
          leads: leadAgents.map((definition) => definition.name),
          skills: candidates.map((skill) => skill.name),
          interactive,
        },
        reserveTokens: settings.reserveTokens,
        report: (payload) => bus.emit("agent:usage", payload),
      });

      const started = await suggestion;

      if ("error" in started) {
        suggestion = undefined;
        notify(started.error, "error");
        return;
      }

      notify(SUGGEST_STARTED, "info");
      started.done
        .then(finishSuggestion)
        .catch((error: unknown) => notify(`skills suggestion failed: ${errorMessage(error)}`, "error"))
        .finally(() => {
          suggestion = undefined;
        });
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

      if ("error" in planned) {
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

      const untrusted = info.projectTrusted ? undefined : resetFields(info, ["project"], fields, false);
      const leftInPlace =
        untrusted && "paths" in untrusted && untrusted.paths.length > 0
          ? `\n${files.project} also sets them and stays as it is: this project is not trusted.`
          : "";
      const message =
        `Removes ${removes} from every agent in:\n${planned.paths.join("\n")}\n` +
        `Other settings and the agent files (agents/*.md) are not changed; agents started from now on use ${after}.` +
        leftInPlace;

      if (!(await host.ui.confirm(title, message))) {
        notify("nothing reset", "info");
        return;
      }

      const written = resetFields(info, scopes, fields, true);

      if ("error" in written) {
        const already =
          written.written.length > 0 ? `; already reset in ${written.written.join(" and ")}` : "";

        if (already) {
          definitions.reload();
        }

        notify(`${written.error}${already}`, "error");
        return;
      }

      definitions.reload();
      notify(
        `reset ${removes} in ${written.paths.join(" and ")}; agents started from now on use the defaults`,
        "info",
      );
    };

    const create = createAgentCommand({
      host,
      template: createPrompt,
      definitions,
      runtime,
      readOnlyUserScope,
    });

    services.provide("agentSetup", {
      usage: {
        setup: "/agents setup",
        suggest: "/agents suggest",
        create: CREATE_USAGE,
        "reset-models": "/agents reset-models",
        "reset-skills": "/agents reset-skills",
      },
      run: {
        setup: runSetup,
        suggest,
        create,
        "reset-models": reset("reset-models"),
        "reset-skills": reset("reset-skills"),
      },
    });

    return async () => {
      stopped = true;

      const running = await suggestion;

      if (running && "stop" in running) {
        await running.stop();
      }
    };
  },
});
