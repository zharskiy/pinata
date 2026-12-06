import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { parseFrontmatter } from "../../../platform/pi-adapter/index.ts";

export type Style = { prompt: string; description?: string };

export const NORMAL = "normal";

export const DEFAULT_STYLE = "concise";

export const NORMAL_DESCRIPTION = "no style, pi's default replies";

export const parseStyle = (text: string): Style | { error: string } => {
  const parsed = parseFrontmatter(text);

  if ("error" in parsed) {
    return parsed;
  }

  const { description } = parsed.data;
  const trimmed = typeof description === "string" ? description.trim() : "";

  return { prompt: parsed.body, description: trimmed || undefined };
};

export const loadStyles = (dir: string): ReadonlyMap<string, Style> =>
  new Map(
    readdirSync(dir)
      .filter((file) => file.endsWith(".md") && file !== `${NORMAL}.md`)
      .sort()
      .flatMap((file): [string, Style][] => {
        const style = parseStyle(readFileSync(join(dir, file), "utf8"));

        return "error" in style ? [] : [[basename(file, ".md"), style]];
      }),
  );
