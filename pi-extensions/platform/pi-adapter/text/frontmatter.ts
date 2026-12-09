import { parseFrontmatter as parseYamlFrontmatter } from "@earendil-works/pi-coding-agent";
import { errorMessage, isPlainObject } from "../../../../shared/helpers/index.ts";

type Frontmatter = { data: Record<string, unknown>; body: string };

export const parseFrontmatter = (source: string): Frontmatter | { error: string } => {
  try {
    const { frontmatter, body } = parseYamlFrontmatter(source);

    if (!isPlainObject(frontmatter)) {
      return { error: "frontmatter must be a map of keys to values" };
    }

    return { data: frontmatter, body: body.trim() };
  } catch (error) {
    return { error: `frontmatter is not valid YAML: ${errorMessage(error)}` };
  }
};
