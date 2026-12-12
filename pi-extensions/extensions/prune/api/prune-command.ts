import type { Host, SessionInfo } from "../../../platform/pi-adapter/index.ts";
import { loadDays, saveDays } from "../core/settings.ts";
import { planIntervals, pruneConfirmed, sweep } from "../core/sweep/prune.ts";
import { INTERVALS, NAMESPACE, sweptDays } from "../core/sweep/settings.ts";
import { itemsOf, type Plan, type Removed, totals } from "../core/sweep/sweep-plan.ts";
import type { Sources } from "../core/sweep/sweep-scan.ts";
import { intervalForm, menuForm } from "../ui/prune-picker.ts";
import {
  ALREADY_OPEN,
  abortedText,
  autoText,
  CONFIRM_TITLE,
  confirmText,
  failedText,
  NO_TERMINAL,
  NOTHING_TEXT,
  outcomeText,
  progressLine,
  REMOVING,
  SCANNING,
  savedWithErrorsText,
  saveFailedText,
  sweepLineText,
  USAGE,
} from "../ui/prune-report.ts";
import type { Swept } from "./plugin.ts";

type Offer = { plans: Plan[]; counts: Removed[] };

export type PruneCommand = {
  sources: (info: SessionInfo) => Sources;
  settings: () => { days: number; errors: readonly string[] };
  started: () => Promise<Swept | undefined> | undefined;
  print: (line: string) => void;
};

const SWEEP_ARG = "sweep";

const joined = (first: Swept | undefined, second: Swept) => {
  if (typeof second === "string" || first === undefined || typeof first === "string") {
    return second;
  }

  const sum = (key: keyof Removed) => first.removed[key] + second.removed[key];

  return {
    removed: { sessions: sum("sessions"), runs: sum("runs"), handoffs: sum("handoffs"), bytes: sum("bytes") },
    empties: first.empties + second.empties,
  };
};

const busy = async <T>(host: Host, text: string, work: () => Promise<T>) => {
  host.ui.setWidget(NAMESPACE, progressLine(text), { above: true });

  try {
    return await work();
  } finally {
    host.ui.setWidget(NAMESPACE, undefined);
  }
};

export const registerPrune = (host: Host, command: PruneCommand) => {
  const { sources } = command;
  let open = false;

  const say = (info: SessionInfo, line: string) => {
    if (info.mode === "print" || info.mode === "json") {
      command.print(line);
      return;
    }

    host.ui.notify(line, "info");
  };

  const sweepNow = async (info: SessionInfo) => {
    const first = await command.started();
    const { days, errors } = command.settings();

    if (days === 0 || errors.length > 0) {
      return sweepLineText(undefined, days, errors.length > 0);
    }

    const outcome = joined(first, await sweep(sources(info), days, Date.now()));

    return typeof outcome === "string"
      ? abortedText(outcome)
      : sweepLineText(outcome.removed, sweptDays(days), false, outcome.empties);
  };

  const choose = (info: SessionInfo, days: number) => {
    const failure = saveDays(info, days);

    if (failure) {
      host.ui.notify(saveFailedText(failure), "warning");
      return;
    }

    const { errors } = loadDays(info);

    if (errors.length > 0) {
      host.ui.notify(savedWithErrorsText(errors), "warning");
      return;
    }

    host.ui.notify(autoText(days), "info");
  };

  const pruneNow = async (info: SessionInfo, confirmed: Plan, days: number) => {
    const expected = totals(confirmed);

    const outcome = await busy(host, REMOVING, () =>
      pruneConfirmed(sources(info), confirmed, days, Date.now()),
    );

    if (typeof outcome === "string") {
      host.ui.notify(abortedText(outcome), "warning");
      return;
    }

    host.ui.notify(outcomeText(outcome, expected, days), "info");
  };

  const pickPrune = async (info: SessionInfo, offer: Offer, selected?: number): Promise<void> => {
    const days = await host.ui.showForm(intervalForm("prune", offer.counts, selected));

    if (days === undefined) {
      return menu(info, offer);
    }

    const index = INTERVALS.indexOf(days);
    const confirmed = offer.plans[index];
    const expected = offer.counts[index];
    const some = itemsOf(expected) > 0;

    if (!some || !(await host.ui.confirm(CONFIRM_TITLE, confirmText(expected, days, confirmed.skipped)))) {
      return pickPrune(info, offer, days);
    }

    await pruneNow(info, confirmed, days);
  };

  const menu = async (info: SessionInfo, offer: Offer | undefined): Promise<void> => {
    const stored = loadDays(info);
    const configured = stored.errors.length === 0 ? stored.settings.days : undefined;
    const kind = await host.ui.showForm(menuForm(offer?.counts[0], configured));

    if (kind === undefined) {
      return;
    }

    if (kind === "prune" && offer && itemsOf(offer.counts[0]) === 0) {
      host.ui.notify(NOTHING_TEXT, "info");
      return;
    }

    if (kind === "prune") {
      return offer && pickPrune(info, offer, configured);
    }

    const days = await host.ui.showForm(intervalForm(kind, offer?.counts ?? [], configured));

    if (days === undefined) {
      return menu(info, offer);
    }

    choose(info, days);
  };

  const run = async (info: SessionInfo) => {
    const plans = await busy(host, SCANNING, () => planIntervals(sources(info), Date.now()));

    if (typeof plans === "string") {
      host.ui.notify(abortedText(plans), "warning");
      await menu(info, undefined);
      return;
    }

    await menu(info, { plans, counts: plans.map(totals) });
  };

  host.registerCommand("prune", {
    description: "Remove old sessions now or set automatic pruning",
    run: async (args) => {
      const info = host.session();
      const arg = args.trim();

      if (arg === SWEEP_ARG) {
        say(info, await sweepNow(info).catch(failedText));
        return;
      }

      if (arg !== "") {
        say(info, USAGE);
        return;
      }

      if (info.mode !== "tui") {
        host.ui.notify(NO_TERMINAL, "info");
        return;
      }

      if (open) {
        host.ui.notify(ALREADY_OPEN, "info");
        return;
      }

      open = true;

      try {
        await run(info);
      } catch (error) {
        host.ui.notify(failedText(error), "warning");
      } finally {
        open = false;
      }
    },
  });
};
