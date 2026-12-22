import { describe, expect, it } from "vitest";
import { configProblem } from "../../config/index.ts";

const ruleWith = (secret: Record<string, unknown>) => ({
  credentials: { rules: [{ id: "corp", host: "corp.test", placeholder: "pinata-corp", secret }] },
});

describe("removed config keys", () => {
  it("names the replacement of each removed key", () => {
    const cases: Array<[unknown, string]> = [
      [
        { resources: { cpus: 2 } },
        "config: resources.cpus was removed: delete it; vm.cpus sizes the VM the sandbox runs in",
      ],
      [
        ruleWith({ file: "~/a.json", pointer: "/a" }),
        'config: credentials.rules[0].secret.pointer was removed: use "key" with the same JSON pointer; "format" defaults to "json"',
      ],
    ];

    cases.forEach(([config, message]) => {
      expect(configProblem(config)).toBe(message);
    });
  });
});
