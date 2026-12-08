# session-prune architecture

Pi-free code that removes old pi sessions and what this package wrote for them: agent runs, handoff folders and liveness markers. `pi-extensions/extensions/prune/` (the sweep at session start and `/prune`) and pinata's daily host prune (`launcher/cli/core/prune-sessions.ts`) both use it through `index.ts`. This file holds the deletion rule the root `AGENTS.md` points to.

## How it fits

`scan` reads the disk once, `plan` picks what is old at a cutoff without reading, so one scan serves every interval `/prune` shows, and `apply` removes the plan chain by chain. The sweep runs them at the configured days, then clears empty handoff folders. `Prune now` scans again after the confirm and applies only what both plans remove (`within`).

## Safety

A chain is the set of sessions linked by `parentSession`, in either direction, at any depth (`session-chains.ts`). A session is fresh when its file is newer than the cutoff; age is the file's mtime. Paths are compared through `pathKey`, which folds case where the file system does, so two spellings of one file are one session.

Prune deletes only:

- session files whose whole chain is older than `days` from `<agentDir>/pi-prune.json` (at session start, and once a day at pinata's launch), or than the days the user picks and confirms in `/prune`; nothing at the configured days while that file is unreadable or invalid;
- after a session file is gone, its agent runs and its handoff folder, each only when it too is older than the cutoff;
- orphan runs, older than the cutoff across their whole run chain: in a stem folder whose session file is neither present nor live, and in `<agentDir>/pi-subagents/<id>/` for an id that is not kept;
- orphan handoff folders that no session or live id claims, older than the cutoff;
- at session start and in pinata's daily launch sweep (not `Prune now`), empty handoff folders whose own mtime is over a day old and that are not named after a live id;
- liveness markers of an ended pi of its own side (host, or the same pinata launch).

Prune never deletes:

- a session whose chain holds a live or fresh session, except a chain that only another side's or launch's markers hold, which goes when the user confirms it in `/prune` ([forced removal](#forced-removal));
- a run whose worktree cleanup is not `removed`, a worktree or a branch; a run without a manifest, or whose manifest cannot be read, is kept, but one whose manifest does not parse as JSON can go;
- anything behind a symbolic link: folders are checked with `lstat` and listed with `withFileTypes`, so no link is followed or removed;
- a session file with no readable header, or its agent runs: its chain counts as live. Its handoff folder and its `pi-subagents/<id>/` folder are judged by their own age, because its id is unknown;
- sessions outside `<agentDir>/sessions/`, which are not swept: `--session <path>` and custom session dirs. In pinata's sandbox the folder in `PI_CODING_AGENT_SESSION_DIR` is swept too. A handoff folder whose session lives elsewhere is judged by its own age;
- anything in a handoff root that is not a real folder owned by the user and closed to group and others' writes; the whole root is skipped and named.

How the code keeps that rule:

- Data in a session folder, which a sandbox can write, can only keep more: a `parentSession` link joins chains, which go only when every member is old and none is live, and a marker of another side counts as live.
- A handoff folder newer than the cutoff stays when its old session goes, and is then judged by its own age, so a forged header id takes no fresh folder. A duplicate id's old copy never takes the handoff folder of a kept session.
- Folders whose names start with a dot are never stems, so `.pi-prune/` holds no runs to remove.
- `plan` throws for a cutoff later than the scan's, because the scan dropped what was fresh at its own cutoff.
- The scan aborts and nothing is removed when the live folder or a session folder's markers cannot be read, or a session header read fails with an error. A file that vanished is skipped.
- `apply` re-reads the markers and `lstat`s every member right before a chain's first removal; a member now live or with another mtime keeps the whole chain. The check is per chain, so a member another pi opens during that chain's removal is not seen.
- A member's runs and handoff folder go only after its own unlink succeeded; the first failed unlink stops the chain.
- Before the orphan runs go, markers are read once more and a run whose folder is now held or whose session file is now live stays.
- `removeRun` checks right before its recursive removal that neither the run's `<stem>/agents` nor `<stem>` is a link. Every other recursive removal is in the handoff root, which only the user can write; `<agentDir>/pi-subagents/` is out of the sandbox's reach.
- Empty handoff folders go through a plain `rmdir`, so one that gained a file stays.

## Forced removal

- A chain is foreign when every live member is live only through folder markers this pi cannot judge (another side's or launch's) and every member has a readable header: none is the current session or its parent, or held by a central marker, a judged live marker or a held folder.
- Only `/prune` removes a foreign chain, after its own second confirm, when it is old and every member was foreign in the confirmed plan; its runs and handoff folder go as for any chain. It is checked again by the same rule right before removal, so one that gained a judged marker, a central marker or a new mtime stays.
- The foreign markers of a removed session stay. They name a gone file and hold no session; until their own side removes them they only keep the orphan runs of that session's stem folder.

## Liveness markers

- A host pi writes a central marker, `<agentDir>/pi-prune/live/<session id>.<pid>.json`, to a temporary name and renames it into place, so no reader sees a half-written marker, and judges every central marker by pid. A sandboxed pi never writes, reads or removes central markers.
- Both sides write folder markers, empty files in `<session folder>/.pi-prune/<side>/`, for the session file and its `parentSession`, only when that file's real folder is a swept session folder; a file elsewhere gets none.
- Pi creates a session's folder only at its first write, so the claim judges a missing folder by its parent's real path and creates it for its own marker, with `<agentDir>/sessions/` when that is missing too; it creates nothing for a folder that is not swept.
- A pi judges by pid only markers of its own side, since it cannot see the other side's processes. Pinata's launcher holds no session, holds the session folders its launches use and passes no launch id, so every sandbox marker counts as live to it; it removes a launch's markers with `clearLaunchMarkers` once that launch's containers are gone.

## Depends on

- `session-header.ts` restates pi's session header rule without pi: the first line of the file, within a byte limit, parsed as JSON, is a header when it is an object with `type` `"session"` and a string `id`. A change in pi's header format must be mirrored here.
- Node has no removal relative to an open folder, so a level swapped for a link between `removeRun`'s check and `rm` is still followed, and a folder-marker level swapped between check and use can redirect the write or removal of one file whose name the caller built; neither is ever recursive.
- `paths.ts` owns the agent-run layout and manifest shape, which subagents builds its runs from. It copies the handoff layout of `pi-extensions/platform/shared`, since `common/` may not import it; `pi-extensions/test/session-prune.test.ts` pins that copy and ties `readDays` to the extension's settings loader.
