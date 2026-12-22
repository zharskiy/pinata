---
name: update-pi
description: Upgrade the pi coding agent that this repository builds on, both the `@earendil-works/pi-*` packages in package.json and the `pi` binary on this machine, and review the whole codebase for what should be rebuilt on pi. Use whenever the user asks to update, upgrade or bump pi, mentions a new pi version or release, asks what changed in pi, wonders whether pi now ships something we do by hand or what we could rebuild on pi, or finds that `npm run check` broke after a pi release. Also use when `pi --version` and the version in package.json disagree. The outcome is a branch that compiles against the new pi with product behaviour unchanged, every unit reviewed against pi's public API, hand-rolled code replaced by pi's where behaviour allows, and the checks green.
---

# Update pi

Pi moves fast and its releases carry both breaking changes and new building blocks, so each one can break this repository or make part of it redundant. An upgrade is done when the repo compiles and tests against the new pi, the `pi` binary on this machine runs the same version, every changelog entry that touches this repo has been acted on or consciously deferred, and every unit has been checked for what pi can now do for it.

Two things stay fixed through the whole process. The product does not change: commands, UI, prompts, written files and timings look and behave the same before and after, so the existing tests are the contract and are not loosened to make an upgrade pass. And pi stays behind the adapter: among shipped extension code only `pi-extensions/platform/pi-adapter/` imports pi packages (biome enforces this), so an extension reaches a pi part through an adapter export.

## 1. Orient

Start from a clean tree on a fresh branch off `main`, named like `chore/update-pi-<new-version>`, because the result is a branch, not a commit on `main`.

Find the three versions and write them down for the final report:

```sh
node -p "require('./package.json').devDependencies['@earendil-works/pi-coding-agent']"   # repo floor
pi --version                                                                               # machine
npm view @earendil-works/pi-coding-agent version                                           # latest
```

`pi` on PATH may be this repo's pinata (step 6). Then `pi --version` prints the pi version the sandbox runs without starting it: the managed install's (`~/.pi/agent/install/current-version`), else that of the pi in npm's global packages (`$(npm root -g)/@earendil-works/pi-coding-agent`), else the repo floor. `~/.pi/agent/bin/pi --version` (or `"$(npm prefix -g)/bin/pi" --version`) asks the host pi itself.

If the user named a version, use that instead of latest. The three packages `pi-ai`, `pi-coding-agent` and `pi-tui` are released in lockstep, so they always move together to the same version.

## 2. Update the repo's dependency

```sh
npm install -D @earendil-works/pi-ai@^<v> @earendil-works/pi-coding-agent@^<v> @earendil-works/pi-tui@^<v>
```

Keep the caret so users on a newer patch still install. `peerDependencies` stay `*`. Check `node_modules/@earendil-works/pi-coding-agent/package.json` for `engines.node`: if pi raised its Node floor, raise `engines` in package.json and the Node version in `.github/workflows/ci.yml` to match, otherwise CI tests against a Node that pi no longer supports.

## 3. Read the changelog, all of it between old and new

The changelog ships with the package: `node_modules/@earendil-works/pi-coding-agent/CHANGELOG.md` (pi-ai and pi-tui have none; their changes are in the same file).
Read every entry from the version above the old one down to the new one, not only the latest heading, because a skipped minor release has its own breaking changes. If the local file is missing or truncated, use `https://github.com/earendil-works/pi/blob/main/packages/coding-agent/CHANGELOG.md` and the releases page of `https://github.com/earendil-works/pi`.

Sort every entry into one of three buckets. Be generous with the first two: an entry that looks unrelated often renames something the adapter imports.

- **May break us.** Anything under Changed, Removed, Deprecated or Breaking, plus any Fixed entry about behaviour we rely on.
  Check the named imports in `pi-extensions/platform/pi-adapter/**` and `pi-extensions/test/framework/pi/**` (grep each symbol it mentions, also in multi-line `import {` blocks).
  Then check the extensions and shared code for what breaks without a type error: event payloads, tool names and results, settings keys, session and agent-dir files, usage figures, keybindings, theme tokens, the extension lifecycle, and workarounds for pi bugs that are now fixed.
  New or changed CLI flags and subcommands belong here: pinata runs only the command lines `launcher/cli/host-routes.ts` recognises with host pi and starts a sandbox for everything else, so a new command that starts no session silently costs a sandbox launch, and a changed one may no longer match.
  New fields of `models.json` or `auth.json` that can hold a secret under an ordinary name belong here: `launcher/hostpi/derive-*.ts` masks unknown fields only by a secret-like name or value.
  So do new checks on a token's text in `pi-ai/dist` (`grep -rnE 'sk-|(apiKey|token)\.(startsWith|includes|match|split)\('`): a placeholder keeps only the literal prefix `sk-ant-oat` or `sk-` and JWT claims.
- **May replace something we built.** New Features and Added entries that overlap with a unit's job. Step 5 decides on them.
- **Irrelevant.** Everything else, each named in the report with one word.

## 4. Fix what broke

Run `npm run typecheck` first: it finds renamed and removed imports faster than reading. Then `npm run test`. Fix each break where it belongs: a change in pi's API in the adapter, so extensions keep the API they have, and an extension's own logic in that extension. If an API change cannot be contained in the adapter, say so before spreading it, because that is a design decision the user should see.

A behaviour change in pi (not a type change) shows up as a failing test or as nothing at all. For each "may break us" entry with no compile error, find the test that covers that path or run that path once by hand. Do not change a test's expectation to match pi's new behaviour; the expectation describes the product. If pi now behaves differently and the extension's output would change, compensate for it, or if that is not possible, stop and tell the user what would change.

## 5. Review the whole codebase against pi

Do this on every upgrade, even when the changelog looks harmless: comparing only new entries never finds the reuse an earlier upgrade missed. The less we hand-roll, the more pi maintains for us, and an extension should hold only what is custom to pinata, clearly structured.

Start from what earlier upgrades deferred (`git log --grep='^build(deps): upgrade pi'`) and the "may replace" entries. Then read every unit: the adapter and the other folders of `pi-extensions/platform/`, each extension, and the launcher.
Compare it with all pi offers today: the exports and type declarations of the three packages, and `docs/` and `examples/` in `node_modules/@earendil-works/pi-coding-agent/`. Only public exports count, because a private field or internal file can change in any release unannounced; where our code already leans on one (such as `SessionManager._persist`), look for a public replacement.
The launcher may not import pi, so reuse there means letting the host pi do the work, through its commands or a `launcher/hostpi/*.mjs` script.

Give each unit a verdict before changing any:

- **Replace with pi's.** The default when pi ships what we hand-roll: wrap pi's part behind the adapter and delete ours.
- **Rebuild.** Pi covers the mechanism but not the behaviour, so its piece goes underneath and our layer stays on top. Or pi's changes leave an extension as a thin wrapper, a duplicate or an awkward shape: rebuild, merge or remove it instead of patching. Name the concrete gain (code deleted, a workaround gone, a clearer boundary); without one, leave the unit alone.
- **Keep.** Pi has nothing for it, or there is a reason to prefer ours. State the reason, and what pi would need to add if you are deferring a reuse.

Commit the bump (step 7) once step 4 is green and the verdicts are in. Work that keeps visible behaviour and passes the existing tests unchanged (tests of deleted code go with it) then goes ahead, each rebuild in its own commit so it can be reviewed and reverted alone; `npm run knip` finds the code it leaves dead.
Ask the user before anything visible, removing an extension, changing the adapter's API widely or deferring a clear win, and propose a large rebuild with its size and gain instead of starting it.

Docs change only where a fact they hold changes. A pi behaviour the adapter now relies on, or no longer needs to work around, goes in `pi-extensions/platform/pi-adapter/ARCHITECTURE.md` under "Depends on", with the conformance test that pins it. An extension's docs change only when a non-derivable fact in them changes, such as "the X is now pi's Y, wrapped by the adapter" in its `ARCHITECTURE.md`; its README only if what the user sees changed, which an upgrade must not do.

## 6. Update pi on this machine

The repo and the machine must agree, because the global pi loads this repository as a package (`packages` in `~/.pi/agent/settings.json`). Update the machine only after step 4 is green, so the user's daily pi is never pointed at an adapter that does not compile against it.

Check how pi is installed:

```sh
readlink "$(command -v pi)"; head -2 "$(command -v pi)"; cat ~/.pi/agent/install/managed-install.json 2>/dev/null
```

`pi` on PATH may be pinata: `~/.local/bin/pi` a wrapper that execs `launcher/bin/pi-dev.js` of a checkout, or a link to `launcher/bin/pi.js` of the npm package.
Then `readlink` says nothing about pi; the real managed install is `~/.pi/agent/install/` (`current-version`, `releases/`) with its own entrypoint `~/.pi/agent/bin/pi`, and without one the host pi is the npm global install at `$(npm root -g)/@earendil-works/pi-coding-agent` with its link `$(npm prefix -g)/bin/pi`, which pinata's `PATH` entry shadows.

A managed install (`managed-install.json` present) updates itself with `pi update`. It writes only inside `~/.pi/agent/install`, so pinata's `~/.local/bin/pi` stays as it is. Through pinata a bare `pi update` runs the host pi's own update on the host, and the sandbox image follows that version at the next launch, which rebuilds it for a few minutes.
An npm global install uses `npm install -g --ignore-scripts @earendil-works/pi-coding-agent@<v>` (pinata runs it as the host pi when there is no managed install, and its image follows it too); a Nix install is the user's to update, say so.

Afterwards `pi --version` must print the new version. Then start the real binary once in this repo and quit, so that extension load errors against it are seen rather than assumed: `~/.pi/agent/bin/pi` (or `"$(npm prefix -g)/bin/pi"` for an npm global install, or `pi` when it is not pinata), since `pi` through pinata starts a sandbox instead.

## 7. Verify and hand over

`npm run check` must pass; it is what CI runs. Then offer the two local-only suites and run the ones the user accepts, since both call real models and need pi credentials and `PI_LIVE_MODEL`:

- `npm run test:live` exercises the real agent paths through pi and catches runtime behaviour changes that unit tests mock away. Recommend it when any entry landed in the "may break us" bucket.
- `npm run evals` checks prompt quality and is the slowest. Recommend it only when prompts or the subagents extension changed.

The bump commit is `build(deps): upgrade pi to <v>`, with a body that names the breaking entries handled and the verdicts of step 5, so the next upgrade can read what was deferred. Do not push or open a PR unless asked.

Close with a report in this shape:

```
pi <old> → <new> (machine: <version>, repo: ^<new>)
Breaking: <entry> → <what was done, file>
Units: <unit> → keep | rebuild | replace with pi's, <why, and done | proposed | deferred>   (one line each; group the unchanged)
Irrelevant: <n> entries (<a few words each>)
Docs: <files touched>
Checks: check ✓, live <ran ✓ | skipped by user>, evals <ran ✓ | skipped by user>
Branch: <name>, <n> commits
```
