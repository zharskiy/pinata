import { describe, expect, it } from "vitest";
import { stepsOf } from "../../cli/core/steps.ts";
import { warningOf } from "../../cli/prompt/task.ts";
import { Cancelled, type Detail, type Prompts } from "../../cli/prompt/types.ts";
import { applyPlan, stepsFrontEnd, wizardFrontEnd } from "../../cli/setup/apply.ts";
import type { Plan } from "../../cli/setup/types.ts";
import { LauncherError } from "../../shared/index.ts";
import type { VmPhase } from "../../vm/index.ts";
import { fakeTimers } from "./prompt/fake-tty.ts";
import { AUTOMATIC_SIZE, documentOf, factsOf } from "./setup-fixtures.ts";

const PLAN: Plan = {
  next: {},
  text: "",
  changes: [],
  reindented: false,
  vm: { kind: "restart", size: AUTOMATIC_SIZE, shares: [], parts: ["size"] },
  problems: [],
};

const interrupted = async (phases: VmPhase[]) => {
  const notes: string[] = [];
  const warnings: string[] = [];
  const prompts = {
    task: async (spec: Parameters<Prompts["task"]>[0]) => {
      await spec.run(() => undefined);

      warnings.push(warningOf(spec));

      throw new Cancelled("interrupt");
    },
    note: (lines: Detail) => {
      notes.push((typeof lines === "function" ? lines(76) : lines).join(" "));
    },
  } as unknown as Prompts;
  const document = documentOf(undefined, "/Users/me/config.json");
  const facts = factsOf();
  const effects = {
    write: async () => undefined,
    vm: async (_action: unknown, progress: (phase: VmPhase) => void) => {
      phases.forEach(progress);

      return "restarted" as const;
    },
  };
  const io = { prompts, plain: true, now: () => 0 };
  const code = await applyPlan(wizardFrontEnd(io, facts), effects, document, {
    plan: PLAN,
    answers: { root: "~/work", vm: "automatic", writeBack: true },
  });

  return { code, said: notes.join("\n"), warned: warnings.join("\n") };
};

describe("stopping waiting for the VM step", () => {
  it("says the VM may be stopped when the wait ends while it stops", async () => {
    const { code, said, warned } = await interrupted(["stopping"]);

    expect(code).toBe(130);
    expect(warned).toBe(
      "The VM is still stopping. Press ctrl-c again to stop waiting; your settings are already saved.",
    );
    expect(said).toContain(
      "Stopped waiting. Your settings are saved; the VM may be stopped now, and the next pi starts it.",
    );
  });
});

const collected = () => {
  const lines: string[] = [];
  const stream = { write: (text: string) => lines.push(text) } as unknown as NodeJS.WritableStream;

  return { stream, text: () => lines.join("") };
};

describe("applying a plan as steps", () => {
  it("prints a failed VM step as one failure line with the reason under it on stderr", async () => {
    const clock = fakeTimers();
    const out = collected();
    const err = collected();
    const document = documentOf(undefined, "/Users/me/config.json");
    const facts = factsOf({ configFile: "/Users/me/config.json" });
    const effects = {
      write: async () => undefined,
      vm: async () => {
        clock.advance(31_000);

        throw new LauncherError("colima start failed");
      },
    };
    const steps = stepsOf({ stdout: out.stream, stderr: err.stream, env: {} }, clock.timers);
    const code = await applyPlan(stepsFrontEnd(steps, facts, clock.timers), effects, document, {
      plan: PLAN,
      answers: { root: "~/work", vm: "automatic", writeBack: true },
    });

    expect(code).toBe(1);
    expect(out.text()).toBe("");
    expect(err.text()).toBe(
      [
        "x Could not restart the VM after 31s.",
        "  colima start failed",
        "x Your settings are saved, but the sandbox VM is not ready. Fix the problem above, then run pinata init again. pinata doctor checks everything.",
        "",
      ].join("\n"),
    );
    expect(clock.live()).toBe(0);
  });
});
