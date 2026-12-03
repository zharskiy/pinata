import type { WidgetHandle } from "../../../platform/pi-adapter/index.ts";
import {
  CONTEXT_BUDGET_CHANNEL,
  type Plugin,
  parseContextBudget,
  parseSessionCost,
  SESSION_COST_CHANNEL,
} from "../../../platform/shared/index.ts";
import { footerState } from "../core/segments.ts";
import { watchChannel } from "../core/status.ts";
import { renderFooter } from "../ui/render.ts";

const CYCLE_BINDING = "app.thinking.cycle";

export const footerPlugin: Plugin<never, never, undefined> = {
  id: "footer",
  enable({ host }) {
    let footer: WidgetHandle | undefined;

    const refresh = () => {
      footer?.refresh();
    };

    const cost = watchChannel(host, SESSION_COST_CHANNEL, parseSessionCost, refresh);
    const budget = watchChannel(host, CONTEXT_BUDGET_CHANNEL, parseContextBudget, refresh);

    host.onSessionStart((info) => {
      const cycleKey = host.ui.keyText(CYCLE_BINDING);

      footer = host.ui.setFooter((width, theme, data) =>
        renderFooter(theme, footerState(host, info.cwd, cycleKey, cost(), budget()), data, width),
      );
    });

    host.onIdle(refresh);
  },
};
