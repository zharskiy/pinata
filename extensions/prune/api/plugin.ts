import { randomBytes } from "node:crypto";
import type { PinataSandbox } from "../../../common/sandbox-contract/index.ts";
import {
  claimMarkers,
  itemsOf,
  readLive,
  releaseMarkers,
  type Side,
  type Sources,
  sweep,
} from "../../../common/session-prune/index.ts";
import type { SessionInfo } from "../../../platform/pi-adapter/index.ts";
import type { Plugin } from "../../../platform/shared/index.ts";
import type { PruneSettings } from "../core/settings.ts";
import { abortedText, removedText, sweepFailedText } from "../ui/prune-report.ts";
import { registerPrune } from "./prune-command.ts";

export type PruneDeps = {
  handoffRoot: string;
  isAlive: (pid: number) => boolean;
  sandbox: PinataSandbox | undefined;
  process: { swept: boolean; markers?: string[] };
};

export const prunePlugin = (deps: PruneDeps): Plugin<never, never, PruneSettings> => ({
  id: "prune",
  enable({ host, settings, settingsErrors }) {
    const side: Side = deps.sandbox
      ? { launch: deps.sandbox.launchId ?? randomBytes(8).toString("hex") }
      : {};

    const sources = (info: SessionInfo): Sources => ({
      agentDir: info.agentDir,
      sessionDir: deps.sandbox?.sessionDir,
      handoffRoot: deps.handoffRoot,
      live: (folders) =>
        readLive(info.agentDir, { session: info, folders: [] }, folders, { isAlive: deps.isAlive, side }),
    });

    const autoSweep = async (info: SessionInfo) => {
      const outcome = await sweep(sources(info), settings.days, Date.now());

      if (typeof outcome === "string") {
        host.ui.notify(abortedText(outcome), "warning");
        return;
      }

      if (itemsOf(outcome.removed) > 0 || outcome.empties > 0) {
        host.ui.notify(removedText(outcome.removed, settings.days, outcome.empties), "info");
      }
    };

    host.onSessionStart((info) => {
      const failure = claimMarkers(deps.process, info, side, deps.sandbox?.sessionDir);

      if (deps.process.swept) {
        return;
      }

      deps.process.swept = true;

      if (settings.days === 0 || settingsErrors().length > 0) {
        return;
      }

      if (failure) {
        host.ui.notify(abortedText(failure), "warning");
        return;
      }

      autoSweep(info)
        .catch((error: unknown) => {
          host.ui.notify(sweepFailedText(error), "warning");
        })
        .catch(() => undefined);
    });

    host.onSessionShutdown((reason) => {
      if (reason === "quit") {
        releaseMarkers(deps.process);
      }
    });

    registerPrune(host, sources);

    return undefined;
  },
});
