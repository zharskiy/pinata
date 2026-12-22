import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseFrontmatter } from "../../../../../platform/pi-adapter/index.ts";
import { agentDefinitionsPlugin } from "../../../api/plugins/agent-definitions.ts";
import {
  loadDefinitions,
  type OverrideCheck,
  parseDefinition,
} from "../../../core/agent-definitions/loader.ts";
import { assemblePromptAppend, knowledgeText } from "../../../core/agent-definitions/prompt.ts";
import { createHarness, PACKAGE_ROOT, tempDir } from "../../support/subagents-harness.ts";

const writeAgent = (dir: string, file: string, content: string) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, file), content);
};

const DEFAULT_LISTS: Record<string, string> = { tools: "all", skills: "all" };

const lists = (extra: string, defaults = DEFAULT_LISTS) =>
  Object.entries(defaults)
    .filter(([key]) => !new RegExp(`^${key}:`, "m").test(extra))
    .map(([key, value]) => `${key}: ${value}\n`)
    .join("");

const agentFile = (name: string, description: string, extra = "subagents: []", body = "") =>
  `---\nname: ${name}\ndescription: ${description}\nlimit: 50000\n${lists(extra)}${extra}\n---\n${body}`;

describe("agent definition parsing", () => {
  it("accepts comma-separated tools", () => {
    const parsed = parseDefinition(
      "---\nname: a\ndescription: d\ntools: read, ls\nskills: []\nmcp: true\nlimit: 60000\nsubagents: []\nmodel: acme/model-a:low\n---\nDo it.",
      "/x/a.md",
      { path: "/x", source: "user" },
    );

    expect(parsed.errors).toEqual([]);
    expect(parsed.definition).toMatchObject({
      name: "a",
      tools: ["read", "ls"],
      mcp: true,
      limit: 60000,
      subagents: [],
      model: "acme/model-a",
      thinking: "low",
      prompt: "Do it.",
      source: "user",
    });
  });

  it("reports every problem of an invalid file", () => {
    const parsed = parseDefinition(
      "---\nname: bad name\nthinking: high\nlimit: 10\nsubagents: 3\nmodel: nova 6\nmcp: maybe\n---\n",
      "/x/bad.md",
      { path: "/x", source: "user" },
    );

    expect(parsed.definition).toBeUndefined();
    expect(parsed.errors).toEqual(
      expect.arrayContaining([
        "description is required",
        "name must be a plain name of letters, digits, '_' and '-', not starting with '-'",
        "limit must be an integer of at least 5000",
        "subagents must be all or a list of names, as a list or a comma-separated string",
        "model must be [provider/]id[:thinking] or inherit[:thinking], without spaces",
        "mcp must be true or false",
      ]),
    );
  });

  it("requires limit and every list field", () => {
    const parsed = parseDefinition("---\nname: a\ndescription: d\n---\n", "/x/a.md", {
      path: "/x",
      source: "user",
    });

    expect(parsed.definition).toBeUndefined();
    expect(parsed.errors).toEqual([
      "limit is required (context limit in tokens, for example limit: 100000)",
      "tools is required (tool names, all for the tools active in the main session, or [] for none)",
      "skills is required (skill names, all for every skill of the agent's caller, or [] for none)",
      "subagents is required (agent names it may start, all for every other agent, or [] for none)",
    ]);
  });
});

describe("model field", () => {
  const parse = (extra: string) =>
    parseDefinition(
      `---\nname: a\ndescription: d\nlimit: 50000\n${lists(extra)}subagents: []\n${extra}\n---\n`,
      "/x/a.md",
      { path: "/x", source: "user" },
    );

  it("accepts a bare model name and a thinking suffix, and inherits the thinking level without one", () => {
    expect(parse("model: model-a:low").definition).toMatchObject({ model: "model-a", thinking: "low" });
    expect(parse("model: acme/model-b:high").definition).toMatchObject({
      model: "acme/model-b",
      thinking: "high",
    });
    expect(parse("model: inherit:max").definition).toMatchObject({ model: undefined, thinking: "max" });
    expect(parse("model: acme/model-b").definition?.thinking).toBeUndefined();
  });
});

describe("agent overrides", () => {
  const dirs = () => {
    const root = tempDir();
    const shipped = join(root, "shipped");
    const user = join(root, "user");

    const fields = "subagents: []\nmodel: acme/one:low";

    writeAgent(shipped, "a.md", agentFile("a", "shipped", `${fields}\nskills: [docs]`));
    writeAgent(shipped, "b.md", agentFile("b", "shipped b", fields));

    return {
      root,
      list: [
        { path: shipped, source: "builtin" as const },
        { path: user, source: "user" as const },
      ],
      user,
    };
  };

  const check = (
    overrides: OverrideCheck["overrides"],
    extra: Partial<OverrideCheck> = {},
  ): OverrideCheck => ({
    overrides,
    skillNames: () => ["docs", "git"],
    modelProblem: (model) => (model.startsWith("acme/") ? undefined : "matches no available model"),
    ...extra,
  });

  it("applies the override field by field on whichever file won, skills included on b, a chore by its empty subagents grant", () => {
    const { list, user } = dirs();

    writeAgent(user, "a.md", agentFile("a", "user", "subagents: []\nmodel: acme/two:high\nskills: [git]"));

    const result = loadDefinitions(list, check({ a: { thinking: "medium" }, b: { skills: ["git"] } }));

    expect(result.notices).toEqual([]);
    expect(result.definitions.get("a")).toMatchObject({
      description: "user",
      model: "acme/two",
      thinking: "medium",
      skills: ["git"],
    });
    expect(result.definitions.get("b")).toMatchObject({
      model: "acme/one",
      thinking: "low",
      skills: ["git"],
    });
  });

  it("replaces model and skills, keeps the file's thinking, and clears the model for inherit", () => {
    const { list } = dirs();

    const result = loadDefinitions(
      list,
      check({ a: { model: "acme/three", skills: [] }, b: { model: "inherit", thinking: "off" } }),
    );

    expect(result.definitions.get("a")).toMatchObject({ model: "acme/three", thinking: "low", skills: [] });
    expect(result.definitions.get("b")).toMatchObject({ model: undefined, thinking: "off" });
  });

  it("warns about a model or skills that fail the check and drops only that field", () => {
    const { list } = dirs();

    const result = loadDefinitions(
      list,
      check({ a: { model: "other/x", thinking: "high", skills: ["docs", "lint"] } }),
    );

    expect(result.definitions.get("a")).toMatchObject({
      model: "acme/one",
      thinking: "high",
      skills: ["docs"],
    });
    expect(result.notices).toEqual([
      { level: "warning", message: 'agents.a.model "other/x": matches no available model; dropped' },
      {
        level: "warning",
        message:
          "agents.a.skills names unknown skill(s) lint (available skills: docs, git); those are dropped",
      },
    ]);
  });

  it("keeps only the known skills of an override over a file that grants all, none when no name is known", () => {
    const { list } = dirs();

    const result = loadDefinitions(list, check({ a: { skills: ["lint"] }, b: { skills: ["git", "lint"] } }));

    expect(result.definitions.get("a")).toMatchObject({ skills: [] });
    expect(result.definitions.get("b")).toMatchObject({ skills: ["git"] });
    expect(result.notices.map((notice) => notice.message)).toEqual([
      "agents.a.skills names unknown skill(s) lint (available skills: docs, git); those are dropped",
      "agents.b.skills names unknown skill(s) lint (available skills: docs, git); those are dropped",
    ]);
  });
});

describe("subagent graph validation", () => {
  const load = (files: Record<string, string>) => {
    const dir = tempDir();

    Object.entries(files).forEach(([name, content]) => {
      writeAgent(dir, `${name}.md`, content);
    });

    return { dir, result: loadDefinitions([{ path: dir, source: "user" }]) };
  };

  it("rejects unknown names, self references and cycles", () => {
    const { dir, result } = load({
      ghost: agentFile("ghost", "g", "subagents: [missing]"),
      narcissus: agentFile("narcissus", "n", "subagents: [narcissus]"),
      ping: agentFile("ping", "p", "subagents: [pong]"),
      pong: agentFile("pong", "p", "subagents: [ping]"),
      ok: agentFile("ok", "o"),
    });

    expect([...result.definitions.keys()]).toEqual(["ok"]);
    expect(result.errors).toEqual(
      expect.arrayContaining([
        { path: join(dir, "ghost.md"), message: "subagents names unknown or invalid agent(s): missing" },
        { path: join(dir, "narcissus.md"), message: "subagents must not include the agent itself" },
        { path: join(dir, "ping.md"), message: "subagents form a cycle: ping -> pong -> ping" },
        { path: join(dir, "pong.md"), message: "subagents form a cycle: pong -> ping -> pong" },
      ]),
    );
  });
});

describe("definition loading", () => {
  it("lets project files override user files and user files override built-ins", () => {
    const root = tempDir();
    const builtin = join(root, "builtin");
    const user = join(root, "user");
    const project = join(root, "project");

    writeAgent(builtin, "scout.md", agentFile("scout", "builtin scout"));
    writeAgent(builtin, "solo.md", agentFile("solo", "builtin only"));
    writeAgent(user, "scout.md", agentFile("scout", "user scout"));
    writeAgent(user, "helper.md", agentFile("helper", "user helper"));
    writeAgent(project, "scout.md", agentFile("scout", "project scout"));

    const result = loadDefinitions([
      { path: builtin, source: "builtin" },
      { path: user, source: "user" },
      { path: project, source: "project" },
    ]);

    expect(result.errors).toEqual([]);
    expect(result.definitions.get("scout")).toMatchObject({
      description: "project scout",
      source: "project",
    });
    expect(result.definitions.get("helper")?.source).toBe("user");
    expect(result.definitions.get("solo")?.source).toBe("builtin");
  });

  it("collects invalid files as errors and keeps loading the rest", () => {
    const dir = tempDir();

    writeAgent(dir, "ok.md", agentFile("ok", "fine"));
    writeAgent(dir, "broken.md", `---\nname: broken\nlimit: 50000\n${lists("")}subagents: []\n---\n`);

    const result = loadDefinitions([{ path: dir, source: "user" }]);

    expect([...result.definitions.keys()]).toEqual(["ok"]);
    expect(result.errors).toEqual([{ path: join(dir, "broken.md"), message: "description is required" }]);
  });

  it("reports a file with invalid YAML by name with the parser's message and keeps loading the rest", () => {
    const dir = tempDir();

    writeAgent(dir, "ok.md", agentFile("ok", '"Use when: quoted"'));
    writeAgent(dir, "colon.md", agentFile("colon", "Use when: unquoted"));

    const result = loadDefinitions([{ path: dir, source: "user" }]);

    expect([...result.definitions.keys()]).toEqual(["ok"]);
    expect(result.definitions.get("ok")?.description).toBe("Use when: quoted");
    expect(result.errors).toEqual([
      { path: join(dir, "colon.md"), message: expect.stringMatching(/^frontmatter is not valid YAML: .+/) },
    ]);
  });

  it("refuses typed YAML values where a field wants another type, and reads an empty value as missing", () => {
    const parsed = parseDefinition(
      "---\nname: bad name\ndescription: 42\nmodel:\n  provider: x\nlimit: '60000'\ntools: true\nskills: null\nsubagents: []\nmcp: 'yes'\n---\n",
      "/x/a.md",
      { path: "/x", source: "user" },
    );

    expect(parsed.definition).toBeUndefined();
    expect(parsed.errors).toEqual([
      "name must be a plain name of letters, digits, '_' and '-', not starting with '-'",
      "description must be a non-empty string",
      "model must be [provider/]id[:thinking] or inherit[:thinking], without spaces",
      "limit must be an integer of at least 5000",
      "tools must be all or a list of names, as a list or a comma-separated string",
      "skills is required (skill names, all for every skill of the agent's caller, or [] for none)",
      "mcp must be true or false",
    ]);
  });

  it("ships the nine agents with the design's folders, models and grants", () => {
    const result = loadDefinitions([{ path: join(PACKAGE_ROOT, "agents"), source: "builtin" }]);
    const names = [
      "fetch",
      "general",
      "image",
      "implementer",
      "planner",
      "reviewer",
      "scout",
      "shell",
      "verifier",
    ];
    const folders: Record<string, string> = {
      fetch: "chores",
      general: "leads",
      image: "chores",
      implementer: "leads",
      planner: "leads",
      reviewer: "leads",
      scout: "chores",
      shell: "chores",
      verifier: "chores",
    };

    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect([...result.definitions.keys()].sort()).toEqual(names);

    expect(
      ["scout", "fetch", "shell", "image", "verifier", "planner", "reviewer", "implementer", "general"].map(
        (name) => {
          const definition = result.definitions.get(name);

          return `${definition?.model?.replace(/^[^/]+\/.+$/, "provider/id")}:${definition?.thinking}`;
        },
      ),
    ).toEqual([
      "provider/id:low",
      "provider/id:low",
      "provider/id:low",
      "provider/id:low",
      "provider/id:low",
      "provider/id:high",
      "provider/id:high",
      "provider/id:medium",
      "provider/id:medium",
    ]);

    result.definitions.forEach((definition) => {
      expect(definition.limit).toBeGreaterThanOrEqual(5000);
      expect(definition.mcp).toBe(folders[definition.name] === "leads");
    });

    const grants = (name: string) => {
      const definition = result.definitions.get(name);

      return [definition?.tools, definition?.skills, definition?.subagents];
    };

    expect(grants("scout")).toEqual([["read", "grep", "find", "ls"], [], []]);
    expect(grants("planner")).toEqual([
      ["read", "grep", "find", "ls", "edit", "write"],
      [],
      ["scout", "shell", "fetch"],
    ]);
    expect(grants("reviewer")).toEqual([
      ["read", "grep", "find", "ls", "bash"],
      ["pinata-tests", "pinata-simplicity"],
      ["scout"],
    ]);
    expect(grants("implementer")).toEqual([
      ["read", "grep", "find", "ls", "edit", "write", "bash"],
      ["pinata-code-style", "pinata-tests"],
      ["scout", "shell"],
    ]);
    expect(grants("fetch")).toEqual([["fetch", "read"], [], []]);
    expect(grants("shell")).toEqual([["bash", "read"], [], []]);
    expect(grants("image")).toEqual([["read"], [], []]);
    expect(grants("verifier")).toEqual([["read", "grep", "find", "ls", "bash"], [], []]);
    expect(grants("general")).toEqual(["all", "all", ["scout", "fetch", "shell", "image"]]);
  });

  it("ships every skill a shipped agent is granted", () => {
    const root = join(PACKAGE_ROOT, "..", "..");
    const result = loadDefinitions([{ path: join(PACKAGE_ROOT, "agents"), source: "builtin" }]);
    const granted = [...result.definitions.values()].flatMap((definition) =>
      Array.isArray(definition.skills) ? definition.skills : [],
    );

    granted.forEach((name) => {
      const skill = parseFrontmatter(
        readFileSync(join(root, "skills", "pinata", name.replace(/^pinata-/, ""), "SKILL.md"), "utf8"),
      );

      expect(skill).toMatchObject({ data: { name } });
    });

    const manifest = JSON.parse(readFileSync(join(root, "..", "package.json"), "utf8"));

    expect(manifest.pi.skills).toEqual(["./pi-extensions/skills"]);
    expect(manifest.files).toContain("pi-extensions/skills");
  });
});

describe("list fields", () => {
  const head = (lists: Record<string, string>) =>
    Object.entries({ tools: "all", skills: "all", subagents: "[]", ...lists })
      .filter(([, value]) => value !== "")
      .map(([key, value]) => `${key}: ${value}`)
      .join("\n");

  const parse = (lists: Record<string, string>) =>
    parseDefinition(`---\nname: a\ndescription: d\nlimit: 50000\n${head(lists)}\n---\n`, "/x/a.md", {
      path: "/x",
      source: "user",
    });

  it("rejects tools entries that are not plain names", () => {
    const parsed = parse({ tools: "[-bash]" });

    expect(parsed.definition).toBeUndefined();
    expect(parsed.errors).toEqual([
      "tools entries must be plain names of letters, digits, '_' and '-', not starting with '-', got: -bash",
    ]);
  });

  it("takes every skill name pi loads that keeps the list readable", () => {
    expect(
      parse({ skills: "[docs, ./style, foo.bar, ns:skill, -lint, web_*, Ünï]" }).definition?.skills,
    ).toEqual(["docs", "./style", "foo.bar", "ns:skill", "-lint", "web_*", "Ünï"]);
  });

  it("takes all and [all] as everything", () => {
    expect(parse({ tools: "all" }).definition?.tools).toBe("all");
    expect(parse({ tools: "[all]" }).definition?.tools).toBe("all");
    expect(parse({ tools: "\n  - all" }).definition?.tools).toBe("all");
  });

  it.each([
    ["tools", "[all, read]", "all, read"],
    ["subagents", "[all, all]", "all, all"],
  ])("rejects %s mixing all with names", (key, value, shown) => {
    const parsed = parse({ [key]: value });

    expect(parsed.definition).toBeUndefined();
    expect(parsed.errors).toEqual([`${key} must be all on its own or a list of names, got: ${shown}`]);
  });

  it("lets subagents: all reach every other agent and never the agent itself", () => {
    const dir = tempDir();

    writeAgent(dir, "lead.md", agentFile("lead", "l", "subagents: all"));
    writeAgent(dir, "worker.md", agentFile("worker", "w", "subagents: [scout]"));
    writeAgent(dir, "scout.md", agentFile("scout", "s"));

    const result = loadDefinitions([{ path: dir, source: "user" }]);

    expect(result.errors).toEqual([]);
    expect(result.definitions.get("lead")?.subagents).toBe("all");
  });

  it("reports a cycle between two agents with subagents: all", () => {
    const dir = tempDir();

    writeAgent(dir, "alpha.md", agentFile("alpha", "a", "subagents: all"));
    writeAgent(dir, "beta.md", agentFile("beta", "b", "subagents: all"));

    const pair = loadDefinitions([{ path: dir, source: "user" }]);
    const hint =
      "subagents: all reaches every other agent, so no agent it can reach may start it; list names instead";

    expect(pair.definitions.size).toBe(0);
    expect(pair.errors).toEqual([
      { path: join(dir, "alpha.md"), message: `subagents form a cycle: alpha -> beta -> alpha; ${hint}` },
      { path: join(dir, "beta.md"), message: `subagents form a cycle: beta -> alpha -> beta; ${hint}` },
    ]);
  });
});

describe("prompt assembly", () => {
  it("appends the base prompt and the agent section, never replacing pi's prompt", () => {
    const parsed = parseDefinition(
      "---\nname: scout\ndescription: d\nlimit: 50000\ntools: all\nskills: all\nsubagents: []\n---\nYou scout.",
      "/x/scout.md",
      { path: "/x", source: "user" },
    );

    expect(
      assemblePromptAppend(
        "# Base\nShared rules.",
        parsed.definition as NonNullable<typeof parsed.definition>,
      ),
    ).toMatchInlineSnapshot(`
      [
        "# Base
      Shared rules.",
        "# Agent: scout

      You scout.",
      ]
    `);
  });

  it("ships a base prompt with the Status line of the result contract", () => {
    const base = readFileSync(join(PACKAGE_ROOT, "prompts", "base-system-prompt.md"), "utf8");

    expect(base).toContain("Status: done | partial | blocked");
  });

  it("fills the knowledge text with the MCP namespace pi shows, and gives none without a server", () => {
    const template = readFileSync(join(PACKAGE_ROOT, "prompts", "knowledge.md"), "utf8");
    const text = knowledgeText(template, "company-kb");

    expect(text).toContain("The `mcp__company_kb` MCP server searches");
    expect(text).not.toContain("{{");
    expect(knowledgeText(template, undefined)).toBeUndefined();
  });

  it("appends the knowledge text last only for agents that can reach MCP tools", () => {
    const harness = createHarness([agentDefinitionsPlugin], { overrides: { knowledgeTool: "company-kb" } });
    const agentsDir = join(harness.host.info.agentDir, "agents");

    writeAgent(agentsDir, "own.md", agentFile("own", "d"));
    writeAgent(agentsDir, "bare.md", agentFile("bare", "d", "tools: []\nsubagents: []"));
    harness.host.start();

    const definitions = harness.services.require("definitions");
    const knowledge = definitions.knowledge();
    const appended = ["general", "own", "scout", "bare"].map((name) =>
      definitions.promptAppend(definitions.get(name) as NonNullable<ReturnType<typeof definitions.get>>),
    );

    expect(knowledge).toContain("mcp__company_kb");
    expect(appended.map((parts) => parts.length)).toEqual([3, 3, 2, 2]);
    expect(appended[0]?.[2]).toBe(knowledge);
    expect(appended[1]?.[2]).toBe(knowledge);
  });
});

describe("agent-definitions plugin", () => {
  it("loads user and trusted project agents and notifies invalid files", () => {
    const harness = createHarness([agentDefinitionsPlugin]);

    writeAgent(join(harness.host.info.agentDir, "agents"), "mine.md", agentFile("mine", "my agent"));
    writeAgent(join(harness.host.info.agentDir, "agents"), "bad.md", "---\nname: bad\n---\n");
    writeAgent(join(harness.host.info.cwd, ".pi", "agents"), "proj.md", agentFile("proj", "p"));

    harness.host.start();

    const definitions = harness.services.require("definitions");

    expect(definitions.get("mine")?.source).toBe("user");
    expect(definitions.get("proj")).toBeUndefined();
    expect(harness.host.notices.map((notice) => notice.message)).toEqual([
      expect.stringContaining("invalid agent file"),
    ]);
    expect(harness.host.mainPrompt).toBeUndefined();

    harness.host.info.projectTrusted = true;
    harness.host.start();

    expect(definitions.get("proj")?.source).toBe("project");
  });

  it("applies settings overrides at session start and reports each failed check once", () => {
    const harness = createHarness([agentDefinitionsPlugin], {
      overrides: {
        agents: {
          scout: { model: "nobody/none", thinking: "high", skills: ["docs"] },
          ghost: { thinking: "low" },
        },
      },
      beforeStart: ({ runtime }) => {
        runtime.skills = ["docs", "pinata-code-style", "pinata-tests", "pinata-simplicity"];
      },
    });

    harness.host.start();

    const scout = harness.services.require("definitions").get("scout");

    expect(scout?.skills).toEqual(["docs"]);
    expect(scout?.thinking).toBe("high");
    expect(scout?.model).not.toBe("nobody/none");
    expect(harness.host.notices).toEqual([
      {
        level: "warning",
        message: expect.stringMatching(
          /^pi-subagents settings: agents\.scout\.model "nobody\/none": .*dropped$/,
        ),
      },
      {
        level: "warning",
        message: 'pi-subagents settings: agents.ghost: no agent named "ghost"; override ignored',
      },
    ]);
  });

  it("shows the warnings of a loaded file on session start", () => {
    const { host, root } = createHarness([agentDefinitionsPlugin]);
    const dir = join(root, "agent", "agents");

    writeAgent(dir, "dup.md", agentFile("dup", "d", "subagents: []\ntools: [read, read]"));
    host.start();

    expect(host.notices.map((notice) => notice.message)).toEqual([
      `pi-subagents: agent file ${join(dir, "dup.md")}: tools lists entries more than once: read`,
    ]);
  });
});
