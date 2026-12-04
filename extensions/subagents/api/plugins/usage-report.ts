import { USAGE_CHANNEL } from "../../../../platform/shared/index.ts";
import type { Plugin } from "../../core/model/plugin.ts";

export const usageReportPlugin: Plugin = {
  id: "usage-report",
  requires: ["run-agent"],
  enable: ({ host, bus }) =>
    bus.on("agent:usage", ({ id, usage, model }) => {
      host.publish(USAGE_CHANNEL, { source: "agents", id, usage, ...(model ? { model } : {}) });
    }),
};
