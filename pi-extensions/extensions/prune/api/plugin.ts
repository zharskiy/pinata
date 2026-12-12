import type { SessionInfo } from "../../../platform/pi-adapter/index.ts";
import type { Plugin } from "../../../platform/shared/index.ts";
import { fallbackStemsRoot } from "../../subagents/index.ts";
import type { PruneSettings } from "../core/settings.ts";
import type { Own } from "../core/sweep/own-session.ts";
import { sweep } from "../core/sweep/prune.ts";
import { sweptDays } from "../core/sweep/settings.ts";
import { itemsOf, type Removed } from "../core/sweep/sweep-plan.ts";
import type { Sources } from "../core/sweep/sweep-scan.ts";
import { abortedText, removedText, sweepFailedText } from "../ui/prune-report.ts";
import { registerPrune } from "./prune-command.ts";

export type Swept = { removed: Removed; empties: number } | string;

export type PruneDeps = {
  handoffRoot: string;
  sessionDir: string | undefined;
  print: (line: string) => void;
  process: { swept?: Promise<Swept | undefined> };
};

const ownOf = (info: SessionInfo): Own => ({
  id: info.id,
  file: info.file,
  parentSession: info.parentSession,
});

export const prunePlugin = (deps: PruneDeps): Plugin<never, never, PruneSettings> => ({
  id: "prune",
  enable({ host, settings, settingsErrors }) {
    let current: SessionInfo | undefined;

    const sources = (info: SessionInfo): Sources => ({
      agentDir: info.agentDir,
      fallbackStemsRoot: fallbackStemsRoot(info.agentDir),
      sessionDir: deps.sessionDir,
      handoffRoot: deps.handoffRoot,
      own: () => (current ? ownOf(current) : ownOf(info)),
    });

    const sweepOnce = async (info: SessionInfo): Promise<Swept | undefined> => {
      if (settings.days === 0 || settingsErrors().length > 0) {
        return undefined;
      }

      return sweep(sources(info), settings.days, Date.now());
    };

    const report = (outcome: Swept | undefined) => {
      if (typeof outcome === "string") {
        host.ui.notify(abortedText(outcome), "warning");
        return;
      }

      if (outcome && (itemsOf(outcome.removed) > 0 || outcome.empties > 0)) {
        host.ui.notify(removedText(outcome.removed, sweptDays(settings.days), outcome.empties), "info");
      }
    };

    host.onSessionStart((info) => {
      current = info;

      if (deps.process.swept) {
        return;
      }

      const started = sweepOnce(info);

      deps.process.swept = started.catch(() => undefined);
      started
        .then(report, (error: unknown) => {
          host.ui.notify(sweepFailedText(error), "warning");
        })
        .catch(() => undefined);
    });

    registerPrune(host, {
      sources,
      settings: () => ({ days: settings.days, errors: settingsErrors() }),
      started: () => deps.process.swept,
      print: deps.print,
    });

    return undefined;
  },
});
