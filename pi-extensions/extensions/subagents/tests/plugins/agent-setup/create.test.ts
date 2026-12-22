import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { agentDefinitionsPlugin } from "../../../api/plugins/agent-definitions.ts";
import { agentRegistryPlugin } from "../../../api/plugins/agent-registry.ts";
import { agentSetupPlugin } from "../../../api/plugins/agent-setup.ts";
import { agentViewPlugin } from "../../../api/plugins/agent-view.ts";
import { createHarness, PACKAGE_ROOT } from "../../support/subagents-harness.ts";

const setup = (readOnlyUserScope = false) => {
  const harness = createHarness([
    agentRegistryPlugin,
    agentDefinitionsPlugin,
    agentSetupPlugin(readOnlyUserScope),
    agentViewPlugin,
  ]);
  const { host, runtime } = harness;
  const userDir = join(host.info.agentDir, "agents");
  const projectDir = join(host.info.cwd, ".pi", "agents");
  const errors = () => host.notices.filter((notice) => notice.level === "error").map((n) => n.message);

  runtime.skills = ["docs", "sql"];
  runtime.skillDescriptions = { docs: "Write project docs", sql: "Review SQL migrations" };

  const briefs = () =>
    host.hidden
      .filter((entry) => entry.message.customType === "pi-subagents-create")
      .map((entry) => entry.message.text);

  return { ...harness, userDir, projectDir, errors, briefs };
};

const shippedProviders = () => [
  ...new Set(
    readdirSync(join(PACKAGE_ROOT, "agents"), { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".md"))
      .flatMap((file) =>
        readFileSync(join(PACKAGE_ROOT, "agents", file), "utf8")
          .split("\n")
          .flatMap((line) => /^model:\s*([^\s/]+)\//.exec(line)?.[1] ?? []),
      ),
  ),
];

describe("/agents create", () => {
  it("sends the main session a brief with the taken names, skills, skeleton and user dir", async () => {
    const { host, briefs, userDir } = setup();

    await host.runCommand("agents", "create");

    expect(briefs()).toHaveLength(1);

    const brief = briefs()[0] ?? "";

    expect(brief).toContain(join(userDir, "<name>.md"));
    expect(brief).toMatch(/Names taken: .*\bscout\b/);
    expect(brief).toContain("implementer");
    expect(brief).toContain("- docs: Write project docs\n- sql: Review SQL migrations");
    expect(brief).toContain("tools: [read, grep, find, ls]\n");
    expect(brief).toContain("subagents: [scout]");
    expect(brief).not.toContain("{{");
    expect(existsSync(userDir)).toBe(false);
  });

  it("names no provider", async () => {
    const { host, briefs } = setup();

    await host.runCommand("agents", "create");

    const providers = shippedProviders();

    expect(providers.length).toBeGreaterThan(0);
    providers.forEach((provider) => {
      expect(briefs()[0]?.toLowerCase()).not.toContain(provider.toLowerCase());
    });
  });

  it("refuses a shipped name, an existing file, an untrusted project and a bad name, sending nothing", async () => {
    const { host, briefs, userDir, errors } = setup();

    await host.runCommand("agents", "create scout");

    expect(errors().at(-1)).toBe('pi-subagents: "scout" is a shipped agent; pick another name');

    mkdirSync(userDir, { recursive: true });
    writeFileSync(join(userDir, "mine.md"), "keep");
    await host.runCommand("agents", "create mine");

    expect(errors().at(-1)).toBe(`pi-subagents: ${join(userDir, "mine.md")} already exists; edit it instead`);

    await host.runCommand("agents", "create local project");

    expect(errors().at(-1)).toBe(
      "pi-subagents: project agents need a trusted project; create a user agent with /agents create <name>",
    );

    await host.runCommand("agents", "create my.agent project");

    expect(errors().at(-1)).toContain('agent name "my.agent" must use');
    expect(briefs()).toEqual([]);
    expect(readFileSync(join(userDir, "mine.md"), "utf8")).toBe("keep");
  });
});

describe("/agents create with a read-only user scope", () => {
  it("briefs only the project agent file and says the user agents are read-only", async () => {
    const { host, briefs, userDir, projectDir } = setup(true);

    host.info.projectTrusted = true;
    await host.runCommand("agents", "create a reviewer for SQL migrations");

    expect(briefs()[0]).toContain(
      `Write it to ${join(projectDir, "<name>.md")} (a project agent). The user agents in ${userDir} are read-only here; do not write one there.`,
    );
    expect(briefs()[0]).not.toContain(join(userDir, "<name>.md"));

    await host.runCommand("agents", "create reviewer-sql project");

    expect(briefs()[1]).toContain(`Write it to ${join(projectDir, "reviewer-sql.md")}.`);
  });
});
