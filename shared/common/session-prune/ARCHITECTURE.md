# session-prune architecture

Pi-free code that removes old pi sessions and what this package wrote for them: agent runs and handoff folders. `pi-extensions/extensions/prune/` (the sweep at session start, `/prune` and `/prune sweep`) uses it through `index.ts`. This file holds the deletion rule the root `AGENTS.md` points to.

## How it fits

`scan` reads the disk once, `plan` picks what is old at a cutoff without reading, so one scan serves every interval `/prune` shows, and `apply` removes the plan chain by chain. The sweep runs them at the configured days, but never under a week (`sweptDays`), then clears empty handoff folders. `Prune now` scans again after the confirm and applies only what both plans remove (`within`).

## Open means fresh

No pi marks the sessions it holds. A session is kept while it is open because the pi holding it keeps it young: `keepFresh` runs at session start and every hour after, keeping atimes. It moves the session file, its `parentSession` (open or not), each only when its real folder is a swept session folder, and the session's agent run folders to one day ago when older, and its handoff folder to six hours ago.

- Each path is opened with `O_NOFOLLOW` and changed through that handle, and only a regular file or a folder of the expected kind is changed, so a link or a planted special file is never followed or touched. A path that is missing or a link is skipped silently; any other failure is reported once per process.
- Every freshness bound sits several hourly ticks under each removal bound for that path (a day under the sweep's one-week floor, six hours under the one-day rule for empty handoff folders), so a pi that missed a few ticks still holds its session.
- A pi asleep, or a sandbox paused, for longer than the configured days minus a day holds nothing: its idle session can go while it sleeps. A sandbox writes these times with its VM's clock, so a VM clock far behind the host's, as after a long sleep, weakens it the same way.
- A pi without this extension holds its session only through pi's own writes, which bump the mtime on every entry.
- The sweeping pi also holds its own session and its parent in memory, by id and by path, so it never removes them even when freshness failed.
- Older releases wrote marker files (`.pi-prune/` in session folders, `<agentDir>/pi-prune/live/`). They are inert: nothing reads, writes or removes them, and a folder whose name starts with a dot is never a stem.

## Safety

A chain is the set of sessions linked by `parentSession`, in either direction, at any depth (`session-chains.ts`). A session is fresh when its file is newer than the cutoff; age is the file's mtime. Paths are compared through `pathKey`, which folds case where the file system does, so two spellings of one file are one session.

Prune deletes only:

- session files whose whole chain is older than the swept days, from `<agentDir>/pi-prune.json` and at least seven (at session start and on `/prune sweep`), or than the days the user picks and confirms in `/prune`; nothing at the configured days while that file is unreadable or invalid;
- after a session file is gone, its agent runs and its handoff folder, each only when it too is older than the cutoff;
- orphan runs, older than the cutoff across their whole run chain: in a stem folder whose session file is absent and is not the sweeping pi's own, and in `<agentDir>/pi-subagents/<id>/` for an id that is not kept;
- orphan handoff folders that no session or held id claims, older than the cutoff;
- in a sweep (not `Prune now`), empty handoff folders whose own mtime is over a day old and that are not named after the sweeping pi's session.

Prune never deletes:

- a session whose chain holds a fresh session, or the sweeping pi's own session or its parent;
- a run whose worktree cleanup is not `removed`, a worktree or a branch; a run without a manifest, or whose manifest cannot be read, is kept, but one whose manifest does not parse as JSON can go;
- anything behind a symbolic link: folders are checked with `lstat` and listed with `withFileTypes`, so no link is followed or removed;
- a session file with no readable header, or its agent runs: its chain is kept. Its handoff folder and its `pi-subagents/<id>/` folder are judged by their own age, because its id is unknown;
- sessions outside `<agentDir>/sessions/` and the folder in `PI_CODING_AGENT_SESSION_DIR`: `--session <path>` and other custom session dirs are not swept. A handoff folder whose session lives elsewhere is judged by its own age;
- anything in a handoff root that is not a real folder owned by the user and closed to group and others' writes; the whole root is skipped and named.

How the code keeps that rule:

- Data in a session folder, which a sandbox can write, can only keep more: a `parentSession` link joins chains, which go only when every member is old.
- A handoff folder newer than the cutoff stays when its old session goes, and is then judged by its own age, so a forged header id takes no fresh folder. A duplicate id's old copy never takes the handoff folder of a kept session.
- `plan` throws for a cutoff later than the scan's, because the scan dropped what was fresh at its own cutoff.
- The scan aborts and nothing is removed when a session header read fails with an error. A file that vanished is skipped.
- `apply` checks the own session again and `lstat`s every member right before a chain's first removal; a member with another mtime keeps the whole chain. The check is per chain, so a member another pi refreshes during that chain's removal is not seen.
- A member's runs and handoff folder go only after its own unlink succeeded; the first failed unlink stops the chain.
- Before an orphan run goes, its session file is checked to be still absent and not the own session. Each orphan run and orphan handoff folder is measured again right before its removal and kept when its age changed.
- `removeRun` checks right before its recursive removal that neither the run's `<stem>/agents` nor `<stem>` is a link. Every other recursive removal is in the handoff root, which only the user can write; `<agentDir>/pi-subagents/` is out of the sandbox's reach.
- Empty handoff folders go through a plain `rmdir`, so one that gained a file stays.

## Depends on

- Pi's `--continue` opens the newest session file by mtime, so an idle open session, or its parent after a fork, that freshness moved to one day ago can become the one `--continue` picks over sessions older than that.
- Node has no compare-and-set for times: a write between `keepFresh`'s `fstat` and `futimes` gets its mtime moved back to the bound. The file stays protected; only `--continue`'s order can suffer.
- `session-header.ts` restates pi's session header rule without pi: the first line of the file, within a byte limit, parsed as JSON, is a header when it is an object with `type` `"session"` and a string `id`. A change in pi's header format must be mirrored here.
- Node has no removal relative to an open folder, so a level swapped for a link between `removeRun`'s check and `rm` is still followed; it is never above the run.
- `paths.ts` owns the agent-run layout and manifest shape, which subagents builds its runs from. It copies the handoff layout of `pi-extensions/platform/shared`, since `common/` may not import it; `pi-extensions/test/session-prune.test.ts` pins that copy and ties `readDays` to the extension's settings loader.
