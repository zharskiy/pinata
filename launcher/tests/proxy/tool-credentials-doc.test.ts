import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type CredentialRule, validateConfig } from "../../config/index.ts";
import { toolConfigValue } from "../../shared/index.ts";
import { tempDir } from "../support/temp-dir.ts";

const DOC = readFileSync(join(import.meta.dirname, "..", "..", "TOOL-CREDENTIALS.md"), "utf8");

type Recipe = ReturnType<typeof validateConfig>;

const recipes = [...DOC.matchAll(/```json\n([\s\S]*?)```/g)].map((match) => JSON.parse(match[1] ?? ""));

const recipeWith = (id: string) => {
  const recipe = recipes.find((entry) =>
    entry.credentials.rules.some((rule: CredentialRule) => rule.id === id),
  );
  const rule: CredentialRule = recipe.credentials.rules.find((entry: CredentialRule) => entry.id === id);

  return { recipe: recipe as Recipe, rule };
};

const PROXY_ONLY_SETTINGS = [
  '<settings xmlns="http://maven.apache.org/SETTINGS/1.0.0">',
  "  <proxies><proxy><id>pinata</id><host>pinata-proxy</host><port>3128</port></proxy></proxies>",
  "</settings>",
  "",
].join("\n");

const runSetup = async (recipe: Recipe, files: Record<string, string> = {}) => {
  const home = tempDir("recipe-sandbox");

  await Promise.all(
    Object.entries(files).map(async ([path, text]) => {
      await mkdir(join(home, path, ".."), { recursive: true });

      await writeFile(join(home, path), text);
    }),
  );

  const env = { HOME: home, PATH: process.env.PATH ?? "", GIT_CONFIG_NOSYSTEM: "1" };

  (recipe.setup ?? []).forEach(([file, ...args]) => {
    execFileSync(file ?? "", args, { cwd: home, env, stdio: "pipe" });
  });

  return home;
};

describe("the tool credential recipes", () => {
  it("are five configs the validator accepts, each with one placeholder used inside", () => {
    expect(recipes).toHaveLength(5);

    recipes.forEach((recipe) => {
      expect(validateConfig(recipe)).toEqual(recipe);

      const placeholders = new Set(recipe.credentials.rules.map((rule: CredentialRule) => rule.placeholder));
      const inside = JSON.stringify([recipe.setup ?? [], recipe.env ?? {}]);

      expect(placeholders.size).toBe(1);
      expect(inside).toContain([...placeholders][0]);
    });
  });

  it("put the npm placeholder under the key the host rule reads", async () => {
    const { recipe, rule } = recipeWith("npm-corp");
    const home = await runSetup(recipe);
    const npmrc = await readFile(join(home, ".npmrc"), "utf8");
    const key = "key" in rule.secret ? rule.secret.key : "";

    expect(toolConfigValue(npmrc, { format: "npmrc", key })).toBe(rule.placeholder);
    expect(toolConfigValue(npmrc, { format: "npmrc", key: "@corp:registry" })).toBe(
      "https://npm.example.internal/",
    );
  });

  it("put the pip placeholder in the password of the index URLs", () => {
    const { recipe, rule } = recipeWith("pypi-corp");
    const urls = Object.values(recipe.env?.set ?? {}).map((value) => new URL(value));

    expect(urls.map((url) => [url.host, url.username, url.password])).toEqual([
      ["pypi.example.internal", "me", rule.placeholder],
      ["pypi.example.internal", "me", rule.placeholder],
    ]);
  });

  it("add a Maven server with the placeholder to pinata's proxy-only settings", async () => {
    const { recipe, rule } = recipeWith("maven-corp");
    const home = await runSetup(recipe, { ".m2/settings.xml": PROXY_ONLY_SETTINGS });
    const settings = await readFile(join(home, ".m2", "settings.xml"), "utf8");

    expect(toolConfigValue(settings, { format: "maven-servers", key: "corp" })).toBe(rule.placeholder);
    expect(settings).toContain("<host>pinata-proxy</host>");
  });

  it("write a private glab config with the placeholder for the self-managed host", async () => {
    const { recipe, rule } = recipeWith("gitlab-corp");
    const home = await runSetup(recipe);
    const config = join(home, ".config", "glab-cli", "config.yml");
    const gitconfig = await readFile(join(home, ".gitconfig"), "utf8");

    expect(await readFile(config, "utf8")).toBe(
      `hosts:\n    gitlab.example.internal:\n        token: ${rule.placeholder}\n        api_host: gitlab.example.internal\n        git_protocol: https\n`,
    );
    expect((await stat(config)).mode & 0o777).toBe(0o600);
    expect(gitconfig).toContain("helper = !glab auth git-credential");
  });
});
