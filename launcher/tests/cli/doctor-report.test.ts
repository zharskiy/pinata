import { describe, expect, it } from "vitest";
import {
  type CheckId,
  failed,
  type NamedCheck,
  passed,
  skipped,
  warned,
} from "../../cli/commands/doctor-checks.ts";
import { type ReportOptions, renderReport } from "../../cli/commands/doctor-report.ts";

const HOME = "/Users/you";

const PLAIN: ReportOptions = { verbose: false, color: false, unicode: false, home: HOME };

const VERBOSE: ReportOptions = { ...PLAIN, verbose: true };

const named = (id: CheckId, result: NamedCheck["result"]): NamedCheck => ({ id, result });

const rule = (label: string, id: string, result: NamedCheck["result"], login = true): NamedCheck => ({
  id: "rule",
  name: label,
  note: `rule ${id}`,
  login,
  result,
});

const answered = (host: string) => passed(`https://${host}/ answered HTTP 200`);

const RULES = [
  rule("a login", "derived:auth:a:key", answered("a.test")),
  rule(
    "b login",
    "derived:auth:b:key",
    failed("https://b.test/: 0", { reasons: ["refused"], hint: "fix b" }),
  ),
  rule("c login", "derived:auth:c:key", answered("c.test")),
];

const HEALTHY: NamedCheck[] = [
  named("pi", passed("1.6.0 at /Users/you/.pi/agent/bin/pi; the sandbox runs the same version")),
  named("provider hosts", passed("43 built-in providers with known hosts")),
  named(
    "sessions",
    passed("/Users/you/.pi/agent/sessions/--repo-- (host pi lists them)", {
      brief: "saved on the host in /Users/you/.pi/agent/sessions/--repo--",
    }),
  ),
  named("host side", passed("")),
  named(
    "vm shares",
    passed("the sandbox VM shares exactly the workspaceRoot, the session dir and pinata's vm dir", {
      brief: "shares the workspace root",
    }),
  ),
  named("vm", passed("")),
  named("vm size", passed("profile pinata has 8 CPUs and 8 GiB", { brief: "8 CPUs, 8 GiB" })),
  named("file cache", passed("the release service is active in the VM and releases at 30720 cached files")),
  named("image", passed("pinata-sandbox:0123456789ab sha256:abc", { brief: "pinata-sandbox:0123456789ab" })),
  named("container", passed("")),
  named("sync", passed("")),
  named("sessions share", passed("writable at the host path", { brief: "writable from the sandbox" })),
  named("proxy", passed("pid 1 port 2")),
  named("proxy health", passed("the proxy answers its health check")),
  named("parent proxy", skipped("no parent proxy configured", { neutral: true })),
  named("isolation", passed("no direct route to the internet (tried 1.1.1.1:443)")),
  named("tls inspection", passed("not inspected", { brief: "not inspected" })),
  named("tls in sandbox", passed("the container trusts TLS to pi.dev through the sandbox proxy")),
  named("mcp", passed("pi mcp list connects to every enabled server")),
  named("trust", passed("the container trusts the proxy's certificate for a.test")),
  rule("a login", "derived:auth:a:key", answered("a.test")),
  named("credential sweep", passed("no credential in the environment, auth.json or mcp.json")),
  named("mcp-auth sweep", passed("no mcp-auth.json in the sandbox yet")),
  named("settings sweep", passed("no settings.json package carries a credential in its URL")),
];

const replaced = (checks: NamedCheck[], id: CheckId, result: NamedCheck["result"]) =>
  checks.map((check) => (check.id === id ? { ...check, result } : check));

describe("the doctor report", () => {
  it("merges each healthy group into one line and hides the checks that are quiet when ok", () => {
    expect(renderReport(HEALTHY, [], PLAIN)).toEqual([
      "Host",
      "  ok pi                1.6.0 at ~/.pi/agent/bin/pi; the sandbox runs the same version",
      "  ok sessions          saved on the host in ~/.pi/agent/sessions/--repo--, writable from the sandbox",
      "",
      "Sandbox",
      "  ok vm                running, 8 CPUs, 8 GiB, shares the workspace root",
      "  ok sandbox           starts here (pinata-sandbox:0123456789ab)",
      "",
      "Network",
      "  ok isolation         no direct route to the internet (tried 1.1.1.1:443)",
      "  ok tls               not inspected; the sandbox trusts HTTPS through the proxy",
      "",
      "Credentials",
      "  ok logins            1 login answered through the proxy (--verbose lists them)",
      "  ok secrets           no real credential inside the sandbox",
      "",
      "All checks passed.",
    ]);
  });

  it("lists every check with its detail and the rule id with --verbose, under the same result", () => {
    const lines = renderReport(HEALTHY, [], VERBOSE);

    expect(lines.filter((line) => line.startsWith("  "))).toHaveLength(HEALTHY.length);
    expect(lines).toContain("  ok image             pinata-sandbox:0123456789ab sha256:abc");
    expect(lines).toContain("  -  parent proxy      no parent proxy configured");
    expect(lines).toContain(
      "  ok a login           https://a.test/ answered HTTP 200 (rule derived:auth:a:key)",
    );
    expect(lines).toContain("Leak sweep");
    expect(lines.at(-1)).toBe("All checks passed.");
  });

  it("prints only the member that is not ok when one member of a group fails, under the same name in both views", () => {
    const broken = replaced(
      HEALTHY,
      "tls in sandbox",
      failed("the container does not trust TLS to pi.dev", { hint: "rebuild the image" }),
    );
    const failing = [
      "  x  tls in sandbox    the container does not trust TLS to pi.dev",
      "     -> rebuild the image",
    ];
    const plain = renderReport(broken, [], PLAIN);

    expect(plain.slice(plain.indexOf("Network"), plain.indexOf("Credentials"))).toEqual([
      "Network",
      "  ok isolation         no direct route to the internet (tried 1.1.1.1:443)",
      ...failing,
      "",
    ]);
    expect(renderReport(broken, [], VERBOSE).join("\n")).toContain(failing.join("\n"));
    expect(plain.at(-1)).toBe("1 check failed (tls in sandbox).");
  });

  it("shows a check that is quiet when ok once it warns or fails, and a parent proxy that is configured", () => {
    const troubled = replaced(
      replaced(
        replaced(HEALTHY, "proxy health", failed("the proxy does not answer its health check")),
        "file cache",
        warned("the release service is not active in the VM; it releases at 30720 cached files"),
      ),
      "parent proxy",
      passed("proxy.corp.test:8080 answers"),
    );
    const lines = renderReport(troubled, [], PLAIN);

    expect(lines).toContain(
      "  !  file cache        the release service is not active in the VM; it releases at 30720 cached files",
    );
    expect(lines).toContain("  x  proxy health      the proxy does not answer its health check");
    expect(lines).toContain("  ok parent proxy      proxy.corp.test:8080 answers");
    expect(lines.some((line) => line.includes(" provider hosts "))).toBe(false);
    expect(lines.at(-1)).toBe("1 check failed (proxy health) and 1 warned (file cache).");
  });

  it("collapses the passing rules into one line after the last rule, naming them others when one did not pass", () => {
    expect(renderReport([RULES[0], RULES[2]] as NamedCheck[], [], PLAIN)).toEqual([
      "Credentials",
      "  ok logins            2 logins answered through the proxy (--verbose lists them)",
      "",
      "All checks passed.",
    ]);
    expect(renderReport(RULES, [], PLAIN)).toEqual([
      "Credentials",
      "  x  b login           https://b.test/: 0",
      "     refused",
      "     -> fix b",
      "  ok logins            2 other logins answered through the proxy (--verbose lists them)",
      "",
      "1 check failed (b login).",
    ]);
  });
});
