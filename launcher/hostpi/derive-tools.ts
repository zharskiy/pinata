import { mergeSections } from "./rules.ts";
import { deriveGitIdentity } from "./tools/git.ts";
import { deriveGlab, glabEnv } from "./tools/glab.ts";
import { deriveMaven } from "./tools/maven.ts";
import { deriveNpmrc } from "./tools/npmrc.ts";
import { derivePip } from "./tools/pip.ts";
import { emptyTools, type ToolsInput, type ToolsSection } from "./types.ts";

const credentialsOf = async (input: ToolsInput) => {
  const [git, glab, npmrc, pip, maven] = await Promise.all([
    deriveGitIdentity(input),
    deriveGlab(input),
    deriveNpmrc(input),
    derivePip(input),
    deriveMaven(input),
  ]);
  return { git, glab, npmrc, pip, maven };
};

export const deriveHostTools = async (input: ToolsInput): Promise<ToolsSection> => {
  if (!input.enabled) {
    const git = await deriveGitIdentity(input);

    return { value: emptyTools(git.value), rules: [], notices: git.notices, registries: [] };
  }

  const { git, glab, npmrc, pip, maven } = await credentialsOf(input);
  const { rules, notices } = mergeSections<unknown>([git, glab, npmrc, pip, maven]);

  return {
    value: {
      glab: glab.value,
      ...(npmrc.value === undefined ? {} : { npmrc: npmrc.value }),
      ...(pip.value === undefined ? {} : { pip: pip.value }),
      maven: maven.value,
      git: git.value,
      env: glabEnv(glab.value),
    },
    rules,
    notices,
    registries: [...npmrc.registries, ...pip.registries, ...maven.registries],
  };
};
