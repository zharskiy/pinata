import { PassThrough, Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { progressLineOf, progressOutputOf } from "../../cli/core/progress-line.ts";

const ERASE = "\r\u001b[2K";

const UTF8 = { LANG: "en_US.UTF-8", TERM: "xterm-256color" };

const setup = (tty: boolean, env: NodeJS.ProcessEnv = UTF8, columns = 80) => {
  const chunks: string[] = [];
  const stderr = Object.assign(
    new Writable({
      write: (chunk: Buffer | string, _encoding, done) => {
        chunks.push(chunk.toString());

        done();
      },
    }),
    { isTTY: tty },
  );
  const terminal = {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    columns,
    rows: 40,
    onResize: () => () => undefined,
  };

  return { deps: { stderr, env, terminal }, text: () => chunks.join("") };
};

describe("progressLineOf", () => {
  it("is absent off a terminal and on a dumb one", () => {
    expect(progressLineOf(setup(false).deps)).toBeUndefined();
    expect(progressLineOf(setup(true, { TERM: "dumb" }).deps)).toBeUndefined();
  });

  it("truncates to the terminal width so the line never wraps", () => {
    const { deps, text } = setup(true, UTF8, 12);

    progressLineOf(deps)?.draw("pinata: build: Step 1/38");

    expect(text()).toBe(`${ERASE}pinata: bu…`);
  });
});

describe("progressOutputOf", () => {
  it("keeps one line per status off a terminal, without escapes", () => {
    const { deps, text } = setup(false);
    const output = progressOutputOf(deps);

    output.line("pinata: preparing");

    output.status("pinata: build: Step 1/2");

    output.status("pinata: build: Step 2/2");

    output.settle();

    expect(text()).toBe("pinata: preparing\npinata: build: Step 1/2\npinata: build: Step 2/2\n");
  });

  it("rewrites one status line in place at a terminal and erases it when settled", () => {
    const { deps, text } = setup(true);
    const output = progressOutputOf(deps);

    output.status("pinata: build: Step 1/2");

    output.status("pinata: build: Step 2/2");

    output.settle();

    expect(text()).toBe(`${ERASE}pinata: build: Step 1/2${ERASE}pinata: build: Step 2/2${ERASE}`);
  });

  it("prints another line above the status line and redraws the status below it", () => {
    const { deps, text } = setup(true);
    const output = progressOutputOf(deps);

    output.status("pinata: build: Step 1/2");

    output.line("pinata: waiting");

    expect(text()).toBe(
      `${ERASE}pinata: build: Step 1/2${ERASE}pinata: waiting\n${ERASE}pinata: build: Step 1/2`,
    );
  });
});
