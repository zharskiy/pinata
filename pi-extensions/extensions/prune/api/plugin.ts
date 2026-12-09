import {
  itemsOf,
  keepFresh,
  type Own,
  type Removed,
  type Sources,
  sweep,
  sweptDays,
} from "../../../../shared/common/session-prune/index.ts";
import { timerSlot } from "../../../../shared/helpers/index.ts";
import type { SessionInfo } from "../../../platform/pi-adapter/index.ts";
import type { Plugin } from "../../../platform/shared/index.ts";
import type { PruneSettings } from "../core/settings.ts";
import { abortedText, freshFailedText, removedText, sweepFailedText } from "../ui/prune-report.ts";
import { registerPrune } from "./prune-command.ts";

const HOUR_MS = 3_600_000;

export type Swept = { removed: Removed; empties: number } | string;

export type PruneDeps = {
  handoffRoot: string;
  sessionDir: string | undefined;
  print: (line: string) => void;
  process: { swept?: Promise<Swept | undefined>; warned: boolean };
};

const ownOf = (info: SessionInfo): Own => ({
  id: info.id,
  file: info.file,
  parentSession: info.parentSession,
});

export const prunePlugin = (deps: PruneDeps): Plugin<never, never, PruneSettings> => ({
  id: "prune",
  enable({ host, settings, settingsErrors }) {
    const timer = timerSlot({ unref: true });
    let current: SessionInfo | undefined;

    const sources = (info: SessionInfo): Sources => ({
      agentDir: info.agentDir,
      sessionDir: deps.sessionDir,
      handoffRoot: deps.handoffRoot,
      own: () => (current ? ownOf(current) : ownOf(info)),
    });

    const freshen = async (info: SessionInfo) => {
      const failure = await keepFresh(
        {
          agentDir: info.agentDir,
          sessionDir: deps.sessionDir,
          handoffRoot: deps.handoffRoot,
          own: ownOf(info),
        },
        Date.now(),
      ).catch((error: unknown) => String(error));

      if (failure && !deps.process.warned) {
        deps.process.warned = true;
        host.ui.notify(freshFailedText(failure), "warning");
      }
    };

    const tick = () => {
      timer.arm(() => {
        if (current) {
          freshen(current).catch(() => undefined);
        }

        tick();
      }, HOUR_MS);
    };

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
      tick();

      const fresh = freshen(info).catch(() => undefined);

      if (deps.process.swept) {
        return;
      }

      const started = fresh.then(() => sweepOnce(info));

      deps.process.swept = started.catch(() => undefined);
      started
        .then(report, (error: unknown) => {
          host.ui.notify(sweepFailedText(error), "warning");
        })
        .catch(() => undefined);
    });

    host.onSessionShutdown(() => {
      timer.clear();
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
