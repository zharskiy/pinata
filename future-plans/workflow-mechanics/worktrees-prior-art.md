# Worktree prior art

What other tools do with git worktrees for agents, kept as evidence for the open questions in [worktrees.md](worktrees.md). Researched 2026-10-17 for the dropped workspace and epic design; only the worktree findings are kept.

## Pitfalls

- **Semantics.** A linked worktree has its own working tree, HEAD and index but shares objects, refs, config, hooks and stash with the main repo; a branch can be checked out in only one worktree at a time ([git-worktree docs](https://git-scm.com/docs/git-worktree), current).
- **Pitfalls** ([workmux caveats](https://workmux.raine.dev/guide/git-worktree-caveats/), 2026; [Claude Code worktrees](https://code.claude.com/docs/en/worktrees), fetched 2026-10-17): gitignored files (`.env`, `node_modules`) are absent; symlinking `node_modules` breaks once dependencies diverge, so install per worktree; build dirs such as Rust `target/` must not be shared (use a compiler cache instead); worktrees do not prevent merge conflicts; hooks are shared and fire in every worktree; submodules need a per-worktree checkout; repo-local LFS/filter drivers are a security concern; IDE indexers can follow `.git` back to the main repo.
- **Prior art for setup.** Claude Code copies gitignored files listed in `.worktreeinclude`, branches subagent worktrees from the remote default branch unless `worktree.baseRef: "head"`, and lets a `WorktreeCreate` hook place worktrees elsewhere (same page). Conductor runs a per-repo `setup` script in every new workspace and exposes the root and workspace paths as env vars ([conductor.json](https://docs.conductor.build/core/conductor-json), 2026).
- **The agent-per-worktree pattern** is now standard (Conductor, Crystal, opentree, Superset, Cursor, Claude Code `isolation: worktree`; [noqta guide](https://noqta.tn/en/blog/git-worktrees-parallel-ai-coding-agents-guide-2026), 2026).

## Lifecycle

Per-worktree dependency install (workmux, Conductor), fetch the default branch before branching (Claude Code `baseRef: "fresh"`), and keep worktrees that hold work until the PR merges (Claude Code's sweep keeps worktrees with unpushed commits). Some tools use one branch name across repos for related worktrees (Etz, `repo start <branch>`).
