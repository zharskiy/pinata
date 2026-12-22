import type { FormFactory } from "../../../../platform/pi-adapter/index.ts";
import { selectForm } from "../../../../platform/ui-kit/index.ts";
import { SETUP_WORDS } from "../../core/model/agent-record.ts";

export const SUBCOMMANDS = ["view", ...SETUP_WORDS] as const;

export type Subcommand = (typeof SUBCOMMANDS)[number];

export const SUBCOMMAND_TEXT: Record<Subcommand, string> = {
  view: "agents list",
  setup: "model and thinking per agent, skills per lead",
  suggest: "an agent proposes skills per lead",
  create: "new agent",
  "reset-models": "remove your model and thinking overrides",
  "reset-skills": "remove your skills overrides",
};

const MENU_TEXT: Record<Subcommand, string> = {
  ...SUBCOMMAND_TEXT,
  suggest: "an agent proposes skills per lead for this project; you confirm in the setup form",
  create: "new agent; the main session asks what it is for and writes it",
  "reset-models": "remove your model and thinking overrides; agents use their defaults again",
  "reset-skills": "remove your skills overrides; agents use their agent files' skills again",
};

export const isSubcommand = (word: string): word is Subcommand =>
  (SUBCOMMANDS as readonly string[]).includes(word);

export const subcommandPicker = (viewText: string): FormFactory<Subcommand | undefined> =>
  selectForm({
    title: "Agents",
    options: SUBCOMMANDS.map((word) => ({
      value: word,
      label: word,
      description: word === "view" ? viewText : MENU_TEXT[word],
    })),
  });
