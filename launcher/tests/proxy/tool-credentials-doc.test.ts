import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type CredentialRule, validateConfig } from "../../config/index.ts";

const DOC = readFileSync(join(import.meta.dirname, "..", "..", "TOOL-CREDENTIALS.md"), "utf8");

const recipes = [...DOC.matchAll(/```json\n([\s\S]*?)```/g)].map((match) => JSON.parse(match[1] ?? ""));

describe("the tool credential recipes", () => {
  it("are three configs the validator accepts, each with one placeholder used inside", () => {
    expect(recipes).toHaveLength(3);

    recipes.forEach((recipe) => {
      expect(validateConfig(recipe)).toEqual(recipe);

      const placeholders = new Set(recipe.credentials.rules.map((rule: CredentialRule) => rule.placeholder));
      const inside = JSON.stringify([recipe.setup ?? [], recipe.env ?? {}]);

      expect(placeholders.size).toBe(1);
      expect(inside).toContain([...placeholders][0]);
    });
  });
});
