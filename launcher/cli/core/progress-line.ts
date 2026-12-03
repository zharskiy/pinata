import { truncate } from "../prompt/style.ts";
import { unicodeOf } from "../prompt/terminal.ts";
import { type CliDeps, isTerminal, writeLine } from "./deps.ts";

const ERASE_LINE = "\r\u001b[2K";

type LineDeps = Pick<CliDeps, "stderr" | "env" | "terminal">;

export interface ProgressOutput {
  line(text: string): void;
  status(text: string): void;
  settle(): void;
}

export const progressEllipsis = (env: NodeJS.ProcessEnv) => (unicodeOf(env) ? "…" : "...");

export const transientLineOf = (stream: NodeJS.WritableStream, columns: () => number, ellipsis: string) => {
  const state = { shown: false };

  return {
    draw: (text: string) => {
      state.shown = true;

      stream.write(`${ERASE_LINE}${truncate(text, Math.max(1, columns() - 1), ellipsis)}`);
    },
    clear: () => {
      if (state.shown) {
        state.shown = false;

        stream.write(ERASE_LINE);
      }
    },
  };
};

export const progressLineOf = (deps: LineDeps) => {
  if (!isTerminal(deps.stderr) || deps.env.TERM === "dumb") {
    return undefined;
  }

  return transientLineOf(deps.stderr, () => deps.terminal.columns, progressEllipsis(deps.env));
};

export const progressOutputOf = (deps: LineDeps): ProgressOutput => {
  const live = progressLineOf(deps);
  const line = (text: string) => writeLine(deps.stderr, text);

  if (live === undefined) {
    return { line, status: line, settle: () => undefined };
  }

  const state: { status?: string } = {};

  return {
    line: (text) => {
      live.clear();

      line(text);

      if (state.status !== undefined) {
        live.draw(state.status);
      }
    },
    status: (text) => {
      state.status = text;

      live.draw(text);
    },
    settle: () => {
      state.status = undefined;

      live.clear();
    },
  };
};
