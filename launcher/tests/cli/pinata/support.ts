import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { runPinata } from "../../../cli/pinata/run.ts";
import { LABELS } from "../../../engine/index.ts";
import type { Vm } from "../../../vm/index.ts";
import { argvOf, type FakeAnswer, type FakeCall } from "../../support/fake-runner.ts";
import { createFakeBackend, createHarness, type HarnessOptions } from "../harness.ts";

const ANSWERS: Record<string, string> = {
  "brew --version": "Homebrew 4.4.0",
  "colima version": "colima version 0.10.3",
  "docker --version": "Docker version 29.1.0, build 0000000",
  "colima delete --profile pinata --force --data": "",
};

const LOCKED_PINATA = ["node_modules", "@zharskiy", "pinata"];

const GLOBAL_NPM = /^npm (install|uninstall) -g /;

interface PinataOptions extends HarnessOptions {
  global?: boolean;
  lockfile?: boolean;
  vm?: Partial<Vm>;
  answer?: (call: FakeCall) => FakeAnswer | undefined;
}

export const writePackages = async (agentDir: string, packages: string[]) => {
  await mkdir(agentDir, { recursive: true });

  await writeFile(join(agentDir, "settings.json"), JSON.stringify({ packages }));
};

export const createPinata = async (options: PinataOptions = {}) => {
  const fake = createFakeBackend({ vm: { inspect: async () => ({ state: "absent" }), ...options.vm } });
  const harness = await createHarness({
    backend: () => fake.backend,
    piScript: false,
    ...options,
    respond: (call) => {
      const line = argvOf(call).join(" ");

      return (
        options.answer?.(call) ??
        (line === "npm prefix -g"
          ? { stdout: `${prefix}\n` }
          : GLOBAL_NPM.test(line)
            ? {}
            : ANSWERS[line] === undefined
              ? undefined
              : { stdout: `${ANSWERS[line]}\n` })
      );
    },
  });
  const prefix = join(harness.root, "npm");
  const packageDir = options.global
    ? join(prefix, "lib", "node_modules", "@zharskiy", "pinata")
    : options.lockfile
      ? join(harness.root, "company", "node_modules", ".pnpm", "@zharskiy+pinata@1.0.0", ...LOCKED_PINATA)
      : join(harness.root, "pinata");
  const stableDir = options.lockfile ? join(harness.root, "company", ...LOCKED_PINATA) : packageDir;
  const packages = async (): Promise<string[]> =>
    JSON.parse(await readFile(join(harness.hostAgentDir, "settings.json"), "utf8").catch(() => "{}"))
      .packages ?? [];
  const busy = () =>
    fake.addContainer({
      name: "other",
      labels: { [LABELS.managed]: "true", [LABELS.install]: "other", [LABELS.role]: "agent" },
      state: "running",
      image: "x",
    });

  await mkdir(options.global || options.lockfile ? packageDir : join(packageDir, ".git"), {
    recursive: true,
  });

  if (options.lockfile) {
    await writeFile(join(harness.root, "company", "package.json"), "{}");

    await mkdir(dirname(stableDir), { recursive: true });

    await symlink(packageDir, stableDir);
  }

  return {
    harness,
    fake,
    packageDir,
    stableDir,
    packages,
    busy,
    home: join(harness.root, "home"),
    shim: join(harness.root, "home", ".local", "bin", "pi"),
    run: (...argv: string[]) => runPinata(argv, harness.deps, packageDir),
    lines: () => harness.calls.map((call) => argvOf(call).join(" ")),
  };
};
