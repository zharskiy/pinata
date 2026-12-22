import type { AnyToolSpec, ToolSpec } from "../../../../platform/pi-adapter/index.ts";
import type { HandoffLimit } from "../../../../platform/shared/index.ts";
import { EXPAND_BINDING } from "../../../../platform/ui-kit/index.ts";
import {
  type AgentStatusDetails,
  type AgentStatusParams,
  snapshotLine,
  snapshotOf,
  unknownText,
} from "../../core/agent-status/snapshot.ts";
import {
  type AgentRecord,
  type AgentRegistry,
  chainTerminal,
  rootCallerId,
  SETUP_CALLER,
} from "../../core/model/agent-record.ts";
import { recordLimit } from "../../core/model/context-limit.ts";
import type { Plugin } from "../../core/model/plugin.ts";
import { statusCall, statusResult } from "../../ui/agent-status/status-text.ts";

type StatusScope = {
  registry: AgentRegistry;
  limit: (record: AgentRecord) => HandoffLimit;
  callerId?: string;
  expandKey: () => string;
};

const description = (listed: string) =>
  `Report state, model, elapsed time, tokens, context use, last output line and result path for one or several agents in one call. Omit ids to list ${listed}. Does not wake or disturb agents. You are woken when a batch you started is done; do not call this in a loop.`;

const visible = ({ registry, callerId }: StatusScope, record: AgentRecord) =>
  callerId !== undefined || rootCallerId(registry, record) !== SETUP_CALLER;

const defaultIds = (scope: StatusScope) =>
  scope.registry
    .list()
    .filter(
      (record) =>
        (scope.callerId === undefined || record.callerId === scope.callerId) &&
        !record.successorId &&
        visible(scope, record),
    )
    .map((record) => record.id);

const lookup = (scope: StatusScope, id: string) => {
  const record = scope.registry.get(id);

  return record && visible(scope, record) ? record : undefined;
};

const statusTool = (scope: StatusScope): ToolSpec<AgentStatusParams, AgentStatusDetails> => ({
  name: "agent_status",
  label: "Agent status",
  description: description(
    scope.callerId === undefined ? "every agent of this session" : "the agents you started",
  ),
  promptSnippet: "check one or several agents without disturbing them",
  parameters: {
    type: "object",
    properties: {
      ids: { type: "array", items: { type: "string" }, description: "Agent ids. Omit for all agents." },
    },
    additionalProperties: false,
  },
  execute: async (params) => {
    const now = Date.now();
    const wanted = params.ids && params.ids.length > 0 ? params.ids : defaultIds(scope);
    const unknownIds = wanted.filter((id) => !lookup(scope, id));

    const agents = wanted
      .flatMap((id) => {
        const record = lookup(scope, id);

        const terminal = record && chainTerminal(scope.registry, record);

        return terminal ? [snapshotOf(terminal, now, { limit: scope.limit(terminal), requestedId: id })] : [];
      })
      .filter((snapshot, index, all) => all.findIndex((other) => other.id === snapshot.id) === index);

    const lines = [...agents.map(snapshotLine), ...unknownIds.map(unknownText)];

    const text = lines.length > 0 ? lines.join("\n") : "No agents in this session.";
    return { text, details: { agents, unknown: unknownIds } };
  },
  renderShell: "row",
  renderCall: statusCall,
  renderResult: statusResult(scope.expandKey),
});

export const agentStatusPlugin: Plugin = {
  id: "agent-status",
  requires: ["agent-registry"],
  enable: ({ host, settings, services }) => {
    const registry = services.require("registry");
    const expandKey = () => host.ui.keyText(EXPAND_BINDING);
    const limit = (record: AgentRecord) => recordLimit(record, settings);

    host.registerTool(statusTool({ registry, limit, expandKey }));

    services.provide("agentStatus", {
      toolFor: (callerId): AnyToolSpec => statusTool({ registry, limit, callerId, expandKey }),
    });
  },
};
