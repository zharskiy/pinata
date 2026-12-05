import { devNull } from "node:os";
import { findOnPath } from "./path-search.ts";
import { noticeOnly, type Section } from "./rules.ts";
import type { GitIdentity, GitIdentityInput } from "./types.ts";

const PROBE_TIMEOUT_MS = 10_000;

const INERT = ["-c", "core.fsmonitor=false", "-c", `core.hooksPath=${devNull}`];

const IDENTITY_LINE = /^user\.(name|email) (.+)$/;

const identityOf = (stdout: string): GitIdentity =>
  Object.fromEntries(
    stdout.split(/\r?\n/).flatMap((line) => {
      const match = IDENTITY_LINE.exec(line.trim());

      return match === null ? [] : [[match[1] ?? "", match[2] ?? ""]];
    }),
  );

export const deriveGitIdentity = async (input: GitIdentityInput): Promise<Section<GitIdentity>> => {
  const git = await findOnPath(input.env, "git", input.excludedRoots);

  if (git === undefined) {
    return noticeOnly({});
  }

  const result = await input.runner
    .run(git, [...INERT, "config", "--global", "--includes", "--get-regexp", "^user\\.(name|email)$"], {
      timeoutMs: PROBE_TIMEOUT_MS,
    })
    .catch(() => undefined);

  if (result?.timedOut === true) {
    return noticeOnly(
      {},
      `git: ${git} config --global did not answer within ${PROBE_TIMEOUT_MS / 1000} s on the host; skipped`,
    );
  }

  return result === undefined || result.code !== 0 ? noticeOnly({}) : noticeOnly(identityOf(result.stdout));
};
