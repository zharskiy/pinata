import { join } from "node:path";
import { configDefaults, defineConfig } from "vitest/config";
import { SANDBOX_SETTING_NAMES } from "./launcher/sandbox-contract/index.ts";

const RESULTS_ENV = "PI_EVAL_RESULTS";

const stamp = new Date().toISOString().replace(/[:.]/g, "-");

const results =
  process.env[RESULTS_ENV] ?? join(import.meta.dirname, "pi-extensions", "test", "evals", ".results", stamp);

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          include: [
            "shared/common/*/tests/**/*.test.ts",
            "shared/helpers/tests/**/*.test.ts",
            "launcher/tests/**/*.test.ts",
            "pi-extensions/platform/*/tests/**/*.test.ts",
            "pi-extensions/extensions/*/tests/**/*.test.ts",
            "pi-extensions/test/framework/tests/**/*.test.ts",
            "pi-extensions/test/evals/**/tests/**/*.test.ts",
            "pi-extensions/test/*.test.ts",
            "test/setup/tests/**/*.test.ts",
            "test/*.test.ts",
          ],
          exclude: [...configDefaults.exclude, "**/*.live.test.ts"],
          environment: "node",
          globalSetup: ["test/setup/stale-temp-dirs-setup.ts"],
          setupFiles: ["test/setup/removal-guard-setup.ts"],
          env: {
            [RESULTS_ENV]: "",
            ...Object.fromEntries(SANDBOX_SETTING_NAMES.map((name) => [name, ""])),
            PI_CODING_AGENT_SESSION_DIR: "",
          },
        },
      },
      {
        test: {
          name: "live",
          include: [
            "pi-extensions/extensions/*/tests/live/**/*.live.test.ts",
            "pi-extensions/platform/pi-adapter/tests/live/**/*.live.test.ts",
            "launcher/tests/live/**/*.live.test.ts",
          ],
          environment: "node",
          setupFiles: ["test/setup/working-copy-guard-setup.ts"],
          fileParallelism: false,
          testTimeout: 600_000,
          hookTimeout: 120_000,
        },
      },
      {
        test: {
          name: "evals",
          include: ["pi-extensions/test/evals/**/*.eval.ts"],
          environment: "node",
          pool: "forks",
          maxWorkers: 1,
          setupFiles: ["test/setup/working-copy-guard-setup.ts"],
          fileParallelism: false,
          testTimeout: 1_800_000,
          hookTimeout: 120_000,
          env: { [RESULTS_ENV]: results },
        },
      },
    ],
  },
});
