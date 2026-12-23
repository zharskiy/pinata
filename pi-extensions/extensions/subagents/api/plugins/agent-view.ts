import { errorMessage } from "../../../../../shared/helpers/index.ts";
import type { OverlayApi } from "../../../../platform/pi-adapter/index.ts";
import { DOT } from "../../../../platform/shared/index.ts";
import { listedTerminals, subtitle, visibleRecords } from "../../core/agent-view/list-model.ts";
import { createAgentSource } from "../../core/agent-view/source.ts";
import { cutChars, stateWord } from "../../core/components/receipt.ts";
import { watchAgents } from "../../core/components/refresh.ts";
import { type AgentRecord, chainLinks, SETUP_WORDS, type SetupWord } from "../../core/model/agent-record.ts";
import { recordLimit } from "../../core/model/context-limit.ts";
import { NAMESPACE } from "../../core/model/paths.ts";
import type { Plugin } from "../../core/model/plugin.ts";
import { createAgentList } from "../../ui/agent-view/list.ts";
import {
  type AgentsOverlay,
  createAgentsOverlay,
  type OverlayParts,
  type OverlayStart,
} from "../../ui/agent-view/overlay.ts";
import {
  isSubcommand,
  SUBCOMMAND_TEXT,
  SUBCOMMANDS,
  type Subcommand,
  subcommandPicker,
} from "../../ui/agent-view/picker.ts";
import { createAgentView } from "../../ui/agent-view/view.ts";

const NO_TERMINAL = `${NAMESPACE}: the agents list needs the interactive terminal`;

export const agentViewPlugin: Plugin = {
  id: "agent-view",
  requires: ["agent-registry"],
  enable: ({ host, runtime, bus, services, settings }) => {
    const registry = services.require("registry");
    const cleared = new Set<string>();

    const source = createAgentSource({ runtime, registry });

    const stop = (id: string) => (services.has("runner") ? services.require("runner").stop(id) : undefined);

    const watch =
      (relevant: (record: AgentRecord) => boolean) =>
      (tickMs: () => number | undefined, onChange: () => void, onTick?: () => void) =>
        watchAgents(bus, { relevant, tickMs, throttleMs: () => settings.renderThrottleMs, onChange, onTick });

    const viewWatch = (id: string) =>
      watch((record) => chainLinks(registry, record).some((link) => link.id === id));

    const listed = () => listedTerminals(visibleRecords(registry.list(), cleared));

    const partsFor = (api: OverlayApi): OverlayParts => ({
      list: (hooks) =>
        createAgentList(
          {
            records: () => registry.list(),
            cleared,
            stop,
            watch: watch(() => true),
            ...hooks,
          },
          api,
        ),
      view: (id, found, back, leave) =>
        createAgentView(
          {
            load: source.loader(id, found),
            back,
            limit: (record) => recordLimit(record, settings),
            stop: () => stop(id),
            watch: viewWatch(id),
            leave,
            clipboard: host.ui,
          },
          api,
        ),
    });

    let active: AgentsOverlay | undefined;

    const openOverlay = (start: OverlayStart, signal?: AbortSignal) =>
      host.ui.openOverlay((outer) => {
        const cancel = () => overlay.close();
        const forget = () => {
          signal?.removeEventListener("abort", cancel);

          if (active === overlay) {
            active = undefined;
          }
        };
        const api: OverlayApi = {
          ...outer,
          close: () => {
            forget();
            outer.close();
          },
        };
        const overlay = createAgentsOverlay(api, start, partsFor(api));

        active = overlay;
        signal?.addEventListener("abort", cancel, { once: true });

        return {
          ...overlay,
          dispose: () => {
            forget();
            overlay.dispose();
          },
        };
      });

    const terminalOrNotice = (id: string) => {
      const terminal = source.find(id);

      if (!terminal) {
        host.ui.notify(`${NAMESPACE}: unknown agent "${id}"`, "warning");
      }

      return terminal;
    };

    const open = async (id: string, { signal }: { signal?: AbortSignal } = {}) => {
      const found = terminalOrNotice(id);

      if (!found || signal?.aborted) {
        return;
      }

      await openOverlay({ kind: "view", id, found }, signal);
    };

    services.provide("agentView", { open });

    const label = (record: AgentRecord) =>
      cutChars(`${record.id}${DOT}${stateWord(record.state)}${DOT}${record.description}`, 100);

    const setup = () => (services.has("agentSetup") ? services.require("agentSetup") : undefined);

    const subcommands = (prefix: string) => {
      const service = setup();

      return SUBCOMMANDS.filter((word) => word.startsWith(prefix) && (service || word === "view")).map(
        (word) => ({ value: word, label: `${word}${DOT}${SUBCOMMAND_TEXT[word]}` }),
      );
    };

    const openList = async () => {
      if (host.session().mode !== "tui") {
        host.ui.notify(NO_TERMINAL, "info");
        return;
      }

      await openOverlay({ kind: "list" });
    };

    const runSetupWord = async (word: SetupWord) => {
      const service = setup();

      if (!service) {
        host.ui.notify(
          `${NAMESPACE}: /agents ${word} needs the agent-setup plugin, which is disabled`,
          "error",
        );
        return;
      }

      await service.run[word]();
    };

    const runSubcommand = (word: Subcommand) => (word === "view" ? openList() : runSetupWord(word));

    const viewText = () => SUBCOMMAND_TEXT.view + subtitle(visibleRecords(registry.list(), cleared));

    const menu = async () => {
      if (!setup() || host.session().mode !== "tui") {
        await openList();
        return;
      }

      const choice = await host.ui.showForm(subcommandPicker(viewText()));

      if (choice) {
        await runSubcommand(choice);
      }
    };

    const usageText = setup() ? ` | ${SETUP_WORDS.map((word) => `/agents ${word}`).join(" | ")}` : "";

    host.registerCommand("agents", {
      description: `Agents: list, set up, suggest or reset. Usage: /agents [view | <id>]${usageText}`,
      complete: (prefix) => [
        ...subcommands(prefix),
        ...listed()
          .filter((record) => record.id.startsWith(prefix))
          .map((record) => ({ value: record.id, label: label(record) })),
      ],
      run: async (args) => {
        const id = args.trim();
        const [word, ...rest] = id.split(/\s+/);

        if (word && isSubcommand(word)) {
          if (word !== "view" && rest.length > 0) {
            host.ui.notify(`${NAMESPACE}: /agents ${word} takes no arguments; run it alone`, "error");
            return;
          }

          await runSubcommand(word);
          return;
        }

        if (id) {
          await open(id);
          return;
        }

        await menu();
      },
    });

    const offLeft = host.ui.onEmptyEditorLeft(() => {
      openOverlay({ kind: "list" }).catch((error: unknown) => {
        host.ui.notify(`${NAMESPACE}: cannot open the agents list: ${errorMessage(error)}`, "warning");
      });
    });

    return () => {
      offLeft();
      active?.close();
    };
  },
};
