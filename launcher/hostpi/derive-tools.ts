import { deriveGitIdentity } from "./tools/git.ts";
import type { ToolsInput, ToolsSection } from "./types.ts";

export const deriveHostTools = async (input: ToolsInput): Promise<ToolsSection> => {
  const git = await deriveGitIdentity(input);

  return { value: { git: git.value }, notices: git.notices };
};
