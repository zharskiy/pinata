import type { AnyToolSpec } from "../../../../platform/pi-adapter/index.ts";
import {
  BACKGROUND_WORK_CHANNEL,
  HANDOFF_PENDING_CHANNEL,
  HANDOFF_REQUEST_TYPE,
  HANDOFF_SEED_TYPE,
  HELD_RESULTS_CHANNEL,
  handoffTool,
  parseHandoffPending,
} from "../../../../platform/shared/index.ts";
import {
  EXPAND_BINDING,
  handoffRequestMessage,
  handoffSeedMessage,
  handoffToolRows,
} from "../../../../platform/ui-kit/index.ts";
import { watchAgents } from "../../core/components/refresh.ts";
import {
  type AgentDefinition,
  type AgentRecord,
  allowlist,
  grantedSubagents,
  isClosed,
  MAIN_CALLER,
} from "../../core/model/agent-record.ts";
import { handoffService } from "../../core/model/handoff.ts";
import { NAMESPACE, readPrompt } from "../../core/model/paths.ts";
import type { Plugin } from "../../core/model/plugin.ts";
import { createBackgroundWork } from "../../core/run-agent/background-work.ts";
import { createOutbox, heldText, wakeMessage } from "../../core/run-agent/outbox.ts";
import { createRunner } from "../../core/run-agent/runner.ts";
import { agentTools, describeRunAgent } from "../../core/run-agent/tools.ts";
import { pendingRows } from "../../ui/run-agent/pending-rows.ts";

export const runAgentPlugin: Plugin = {
  id: "run-agent",
  requires: ["agent-registry", "agent-definitions"],
  enable: ({ host, runtime, bus, settings, services, paths }) => {
    const registry = services.require("registry");
    const definitions = services.require("definitions");

    const work = createBackgroundWork((count) => {
      host.publish(BACKGROUND_WORK_CHANNEL, { source: NAMESPACE, count });
    });
    const hints = {
      manage: () => !settings.disabledPlugins.includes("agent-panel"),
      list: () => services.has("agentView"),
      expandKey: () => host.ui.keyText(EXPAND_BINDING),
    };

    let handoffPending = false;
    let deliverHeld = () => {};

    const outbox = createOutbox({
      isBusy: () => handoffPending,
      deliver: (texts) => {
        host.sendHiddenMessage(wakeMessage(texts));
        work.sent();
      },
      onIdle: (handler) => {
        deliverHeld = handler;
      },
      onHeld: (texts) => {
        host.publish(HELD_RESULTS_CHANNEL, { source: NAMESPACE, text: heldText(texts) });
      },
      coalesce: true,
    });

    const offPending = host.subscribe(HANDOFF_PENDING_CHANNEL, (data) => {
      const pending = parseHandoffPending(data)?.pending;

      if (pending === undefined || pending === handoffPending) {
        return;
      }

      handoffPending = pending;

      if (!pending) {
        deliverHeld();
      }
    });

    const guide = readPrompt(paths.root, "delegating.md");

    const describe = (allowed: AgentDefinition[], callerDepth: number, childCap?: number) =>
      describeRunAgent(
        allowed.map((agent) => ({
          ...agent,
          subagents: grantedSubagents(definitions, agent.name, callerDepth + 1, settings.maxDepth),
        })),
        { callerDepth, maxDepth: settings.maxDepth, maxConcurrent: settings.maxConcurrent, childCap },
        guide,
      );

    const childTools = (record: AgentRecord): AnyToolSpec[] => {
      const own = definitions.get(record.agent);
      const allowed = grantedSubagents(definitions, record.agent, record.depth, settings.maxDepth)
        .map((name) => definitions.get(name))
        .filter((definition): definition is AgentDefinition => definition !== undefined);

      const granted = own && allowlist(own.tools)?.includes("fetch") && services.has("fetchTool");
      const extra: AnyToolSpec[] = [
        handoffTool({
          target: () => {
            const live = registry.get(record.id);

            return live && { path: live.handoffPath, requested: live.handoffRequested };
          },
          validate: handoffService.validate,
          rows: handoffToolRows(() => registry.get(record.id)?.handoffPath),
        }),
        ...(granted ? [services.require("fetchTool").tool()] : []),
      ];

      if (allowed.length === 0) {
        return extra;
      }

      const description = describe(allowed, record.depth, settings.maxChildrenPerAgent);
      const childDeps = { runner, registry, rows: pendingRows({ registry, hints }) };

      const tools: AnyToolSpec[] = [...extra, ...agentTools(childDeps, description, record.id)];

      if (services.has("agentStatus")) {
        tools.push(services.require("agentStatus").toolFor(record.id));
      }

      return tools;
    };

    const keyText = (binding: string) => host.ui.keyText(binding);

    host.registerMessageRenderer(HANDOFF_REQUEST_TYPE, handoffRequestMessage(keyText));
    host.registerMessageRenderer(HANDOFF_SEED_TYPE, handoffSeedMessage(keyText));

    const runner = createRunner({
      registry,
      runtime,
      bus,
      settings,
      definitions,
      outbox,
      session: () => host.session(),
      toolsFor: childTools,
    });

    services.provide("runner", runner);

    const invalidators = new Map<string, () => void>();

    const safeInvalidate = (batchId: string) => {
      try {
        invalidators.get(batchId)?.();
      } catch {
        invalidators.delete(batchId);
      }
    };

    const offChanged = watchAgents(bus, {
      relevant: (record) => invalidators.has(record.batchId),
      tickMs: () => undefined,
      throttleMs: () => settings.renderThrottleMs,
      onChange: () => Array.from(invalidators.keys()).forEach(safeInvalidate),
    });

    const offStarted = bus.on("batch:started", ({ batchId, callerId }) => {
      if (callerId === MAIN_CALLER) {
        work.started(batchId);
      }
    });

    const offSettled = bus.on("batch:settled", ({ batchId }) => {
      work.settled(batchId);
      safeInvalidate(batchId);
      invalidators.delete(batchId);
    });

    host.onAssistantStart(() => {
      work.answered();
    });

    host.onIdle(({ aborted }) => {
      if (aborted) {
        work.answered();
      }
    });

    const onRendered = (batchId: string, invalidate: () => void) => {
      if (invalidators.has(batchId) || registry.batch(batchId).some((record) => !isClosed(record.state))) {
        invalidators.set(batchId, invalidate);
      }
    };

    const toolDeps = { runner, registry, rows: pendingRows({ registry, hints, onRendered }) };

    let registeredDescription: string | undefined;

    const registerAgentTools = () => {
      const description = describe(definitions.list(), 1);

      if (description === registeredDescription) {
        return;
      }

      registeredDescription = description;

      agentTools(toolDeps, description).forEach((tool) => {
        host.registerTool(tool);
      });
    };

    const mainPrompt = readPrompt(paths.root, "main-session.md");
    const statusPrompt = readPrompt(paths.root, "main-session-agent-status.md");

    registerAgentTools();
    host.onSessionStart(() => {
      registerAgentTools();

      const status = services.has("agentStatus") ? statusPrompt : undefined;

      host.setMainPrompt(
        [mainPrompt, status, definitions.knowledge()].filter((part) => part !== undefined).join("\n\n"),
      );
    });

    host.onSessionShutdown(async (reason) => {
      outbox.clear();
      await runner.shutdown(`session ${reason}`);
    });

    return () => {
      offPending();
      offChanged();
      offStarted();
      offSettled();
      invalidators.clear();
    };
  },
};
