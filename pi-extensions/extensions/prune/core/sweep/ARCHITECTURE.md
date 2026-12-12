# prune sweep architecture

The pi-free part of prune that removes old pi sessions and what this package wrote for them: agent runs and handoff folders. The rest of the extension (the sweep at session start, `/prune` and `/prune sweep`) calls it. This file holds the deletion rule the root `AGENTS.md` points to.

## How it fits

`scan` reads the disk once, `plan` picks what is old at a cutoff without reading, so one scan serves every interval `/prune` shows, and `apply` removes the plan chain by chain. The sweep runs them at the configured days, but never under 30 (`sweptDays`), then clears empty handoff folders. `Prune now` scans again after the confirm and applies only what both plans remove (`within`).

## Residual exposure

Nothing marks or protects a session that another pi has open: it is safe only because pi's own appends keep an active session's mtime current. A pi left open with no message for the prune age (at least 30 days), or a session already past that age that is opened and not yet written, can be removed by another pi's sweep or the daily job; the running pi then recreates the file without its history. That is the accepted cost of having no liveness state.

Older releases wrote marker files (`.pi-prune/` in session folders, `<agentDir>/pi-prune/live/`). They are inert: nothing reads, writes or removes them, and a folder whose name starts with a dot is never a stem.

## Safety

A chain is the set of sessions linked by `parentSession`, in either direction, at any depth (`session-chains.ts`). A session is fresh when its file is newer than the cutoff; age is the file's mtime. Paths are compared through `pathKey`, which folds case where the file system does, so two spellings of one file are one session.

Prune deletes only:

- session files whose whole chain is older than the swept days, from `<agentDir>/pi-prune.json` and at least 30 (at session start and on `/prune sweep`), or than the days the user picks and confirms in `/prune`; nothing at the configured days while that file is unreadable or invalid;
- after a session file is gone, its agent runs and its handoff folder, each only when it too is older than the cutoff;
- orphan runs, older than the cutoff across their whole run chain: in a stem folder whose session file is absent and is not the sweeping pi's own, and in `<root>/<id>/` of an announced run root for an id that is not kept;
- orphan handoff folders that no session or held id claims, older than the cutoff;
- in a sweep (not `Prune now`), empty handoff folders whose own mtime is over a day old and that are not named after the sweeping pi's session.

Prune never deletes:

- a session whose chain holds a fresh session, or the sweeping pi's own session or its parent;
- a run whose worktree cleanup is not `removed`, a worktree or a branch; a run without a manifest, or whose manifest cannot be read, is kept, but one whose manifest does not parse as JSON can go;
- anything behind a symbolic link: folders are checked with `lstat` and listed with `withFileTypes`, so no link is followed or removed;
- a session file with no readable header, or its agent runs: its chain is kept. Its handoff folder and its `<root>/<id>/` folders are judged by their own age, because its id is unknown;
- sessions outside `<agentDir>/sessions/` and the folder in `PI_CODING_AGENT_SESSION_DIR`: `--session <path>` and other custom session dirs are not swept. A handoff folder whose session lives elsewhere is judged by its own age;
- anything in a handoff root that is not a real folder owned by the user and closed to group and others' writes; the whole root is skipped and named.
- anything in an announced run root that is not an absolute, normalised path naming a real folder directly in `<agentDir>`: such a root is ignored whole, so no extension can point the sweep at another folder.

How the code keeps that rule:

- Data in a session folder, which a sandbox can write, can only keep more: a `parentSession` link joins chains, which go only when every member is old.
- A handoff folder newer than the cutoff stays when its old session goes, and is then judged by its own age, so a forged header id takes no fresh folder. A duplicate id's old copy never takes the handoff folder of a kept session.
- `plan` throws for a cutoff later than the scan's, because the scan dropped what was fresh at its own cutoff.
- The scan aborts and nothing is removed when a session header read fails with an error. A file that vanished is skipped.
- `apply` checks the own session again and `lstat`s every member right before a chain's first removal; a member with another mtime keeps the whole chain. The check is per chain, so a member another pi writes during that chain's removal is not seen.
- A member's runs and handoff folder go only after its own unlink succeeded; the first failed unlink stops the chain.
- Before an orphan run goes, its session file is checked to be still absent and not the own session. Each orphan run and orphan handoff folder is measured again right before its removal and kept when its age changed.
- `removeRun` checks right before its recursive removal that neither the run's `<stem>/agents` nor `<stem>` is a link. Every other recursive removal is in the handoff root, which only the user can write, or in an announced run root, which sits directly in `<agentDir>`, out of the sandbox's reach.
- Empty handoff folders go through a plain `rmdir`, so one that gained a file stays.

## Depends on

- `session-header.ts` restates pi's session header rule without pi: the first line of the file, within a byte limit, parsed as JSON, is a header when it is an object with `type` `"session"` and a string `id`. A change in pi's header format must be mirrored here.
- Node has no removal relative to an open folder, so a level swapped for a link between `removeRun`'s check and `rm` is still followed; it is never above the run.
- The agent-run layout, the manifest shape and how a manifest is read (`runRules`) come from `pi-extensions/platform/shared`, which subagents writes its runs by; the handoff layout comes from there too. Folders of runs without a session file are the run roots extensions announce through `pi-extensions/platform/shared` at load, read at sweep time into `Sources`, since prune may name no other extension.
- A root is swept only while the extension that announces it is loaded; without it, its old runs stay on disk.
