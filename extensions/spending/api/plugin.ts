import {
  MIRROR_STATUS_PREFIX,
  type Plugin,
  SESSION_COST_CHANNEL,
  USAGE_CHANNEL,
} from "../../../platform/shared/index.ts";
import { createSpending } from "../core/spending.ts";
import { footerText } from "../ui/footer-text.ts";

const STATUS_KEY = `${MIRROR_STATUS_PREFIX}spending`;

export const spendingPlugin: Plugin<never, never, undefined> = {
  id: "spending",
  enable({ host }) {
    let closed = false;
    let started = false;

    const spending = createSpending(host);

    const refresh = () => {
      const cost = spending.sessionCost();

      host.ui.setStatus(STATUS_KEY, footerText(cost));
      host.publish(SESSION_COST_CHANNEL, cost);
    };

    host.subscribe(USAGE_CHANNEL, (data) => {
      if (closed || !spending.record(data)) {
        return;
      }

      refresh();
    });

    host.onSessionStart((info) => {
      if (started) {
        refresh();
        return;
      }

      started = true;

      if (info.created && info.parentSession) {
        spending.inherit(info.parentSession);
      }

      refresh();
    });

    host.onTurnEnd(refresh);

    host.onCompact(refresh);

    host.onIdle(() => {
      spending.persist();
      refresh();
    });

    host.onSessionShutdown(() => {
      spending.persist();
      closed = true;
    });
  },
};
