import { describe, expect, it } from "vitest";
import { configProblem } from "../../config/index.ts";

const ruleWith = (secret: Record<string, unknown>) => ({
  credentials: { rules: [{ id: "corp", host: "corp.test", placeholder: "pinata-corp", secret }] },
});

describe("removed config keys", () => {
  it("names the replacement of each removed key", () => {
    const cases: Array<[unknown, string]> = [
      [
        { credentials: { derive: { enabled: false } } },
        "config: credentials.derive.enabled was removed: delete it; credentials.derive.hosts lists the hosts to derive credentials for, and [] derives none",
      ],
      [
        { resources: { cpus: 2 } },
        "config: resources.cpus was removed: delete it; vm.cpus sizes the VM the sandbox runs in",
      ],
      [
        { resources: { memoryGiB: 4 } },
        "config: resources.memoryGiB was removed: delete it; vm.memoryGiB sizes the VM the sandbox runs in",
      ],
      [
        { vm: { releaseFileCache: false } },
        "config: vm.releaseFileCache was removed: delete it; the VM's file cache is now always released before your Mac runs out of open files",
      ],
      [
        { sessions: { host: false } },
        "config: sessions.host was removed: delete it; sessions now always stay in host pi's session folder",
      ],
      [
        { sessions: { host: true } },
        "config: sessions.host was removed: delete it; sessions now always stay in host pi's session folder",
      ],
      [
        ruleWith({ file: "~/a.json", pointer: "/a" }),
        'config: credentials.rules[0].secret.pointer was removed: use "key" with the same JSON pointer; "format" defaults to "json"',
      ],
      [
        ruleWith({ env: "URL", urlPassword: true }),
        'config: credentials.rules[0].secret.urlPassword was removed: use "url": "password"',
      ],
      [
        ruleWith({ file: "/p.conf", format: "ini", key: "a.b", urlUsername: true }),
        'config: credentials.rules[0].secret.urlUsername was removed: use "url": "username"',
      ],
    ];

    cases.forEach(([config, message]) => {
      expect(configProblem(config)).toBe(message);
    });
  });

  it("accepts the replacements", () => {
    expect(configProblem({ credentials: { derive: { hosts: [] } } })).toBeUndefined();
    expect(configProblem(ruleWith({ file: "~/a.json", key: "/a" }))).toBeUndefined();
    expect(configProblem(ruleWith({ env: "URL", url: "password" }))).toBeUndefined();
  });
});
