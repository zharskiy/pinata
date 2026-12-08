import type { CustomMessage } from "../../../../platform/pi-adapter/index.ts";
import { NAMESPACE } from "../model/paths.ts";

type CallerChannel = {
  isBusy(): boolean;
  deliver(texts: string[]): void;
  onIdle(handler: () => void): void;
  onHeld?(texts: string[]): void;
  coalesce?: boolean;
};

export type Outbox = {
  post(text: string): void;
  pending(): number;
  clear(): string[];
};

export const joinTexts = (texts: string[]) => texts.join("\n\n---\n\n");

const HELD_HEADING = "Batch results that arrived while the handoff was pending:";

export const heldText = (texts: string[]) =>
  texts.length === 0 ? "" : [HELD_HEADING, joinTexts(texts)].join("\n\n");

export const wakeMessage = (texts: string[]): CustomMessage => ({
  customType: `${NAMESPACE}:wake`,
  text: joinTexts(texts),
});

export const createOutbox = (channel: CallerChannel): Outbox => {
  const held: string[] = [];

  const flush = () => {
    if (held.length > 0) {
      channel.deliver(held.splice(0));
    }
  };

  const release = () => {
    if (channel.isBusy()) {
      channel.onHeld?.(held);
      return;
    }

    flush();
  };

  channel.onIdle(flush);

  return {
    post: (text) => {
      held.push(text);

      if (channel.isBusy()) {
        channel.onHeld?.(held);
        return;
      }

      if (!channel.coalesce) {
        flush();
        return;
      }

      if (held.length === 1) {
        queueMicrotask(release);
      }
    },
    pending: () => held.length,
    clear: () => held.splice(0),
  };
};
